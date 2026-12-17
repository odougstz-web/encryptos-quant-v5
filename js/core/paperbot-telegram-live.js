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
  const COST_PCT = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage
  const PAPER_TEST_UNLIMITED_ENTRIES = false;
  const TRADE_AUDIT = root.EncryptosPaperBotAudit || {
    updateExtrema(position, high, low, at, source) {
      const entry = Number(position && position.entry);
      if (!Number.isFinite(entry) || entry <= 0) return false;
      const side = String(position.side || 'LONG').toUpperCase();
      const favorable = side === 'LONG' ? Number(high) : Number(low);
      const adverse = side === 'LONG' ? Number(low) : Number(high);
      if (![favorable, adverse].every((n) => Number.isFinite(n) && n > 0)) return false;
      const openedAt = Number(position.openedAt) || 0;
      if (openedAt > 0 && Number(at) < openedAt) return false;
      const favPct = Math.max(0, ((side === 'LONG' ? favorable - entry : entry - favorable) / entry) * 100);
      const advPct = Math.max(0, ((side === 'LONG' ? entry - adverse : adverse - entry) / entry) * 100);
      let changed = false;
      if (favPct > (Number(position.maxFavorablePct) || 0)) { position.maxFavorablePct = Number(favPct.toFixed(4)); position.maxFavorableAt = at; position.maxFavorableSource = source || 'RANGE'; changed = true; }
      if (advPct > (Number(position.maxAdversePct) || 0)) { position.maxAdversePct = Number(advPct.toFixed(4)); position.maxAdverseAt = at; position.maxAdverseSource = source || 'RANGE'; changed = true; }
      if (Number(at) > (Number(position.lastRangeCandleAt) || 0)) { position.lastRangeCandleAt = at; changed = true; }
      position.extremaSource = source || 'RANGE';
      return changed;
    },
    calculatePartialQuantity(initialQty, openQty, pct) {
      const initial = Number(initialQty), open = Number(openQty), percent = Number(pct);
      if (![initial, open, percent].every(Number.isFinite) || initial <= 0 || open <= 0 || percent <= 0) return 0;
      return Math.min(open, initial * Math.min(75, percent) / 100);
    },
    auditClosedTrade(record) {
      const net = Number(record.netUsd), gross = Number(record.grossUsd), fees = Number(record.feesUsd);
      const hasValue = (value) => value !== null && value !== undefined && value !== '';
      if (!hasValue(record.netUsd) || !hasValue(record.grossUsd) || !hasValue(record.feesUsd) || ![net, gross, fees].every(Number.isFinite)) {
        return { status: 'INCOMPLETE', differenceUsd: null, formula: 'grossUsd - feesUsd = netUsd' };
      }
      const diff = Number((net - (gross - fees)).toFixed(4));
      return { status: Math.abs(diff) <= 0.03 ? 'OK' : 'REVIEW', differenceUsd: diff, formula: 'grossUsd - feesUsd = netUsd' };
    }
  };

  const DEFAULT_CFG = {
    maxOpenPositions: 6,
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
    maxTradesShift: 0, // 0 = ilimitado no modo de teste Paper.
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

  let ws = null;
  let wsKey = '';
  const livePrices = {};
  let latestCoins = {};
  let runtimeStatusLastAt = 0;

  function publishRuntimeStatus(force) {
    const statusApi = root.EncryptosEngineRuntimeStatus;
    const now = Date.now();
    if (!statusApi || typeof statusApi.publish !== 'function' || (!force && now - runtimeStatusLastAt < 4000)) return;
    runtimeStatusLastAt = now;
    statusApi.publish('paperBot', {
      enabled: cfg.operationalConfirmed === true && cfg.enabled === true,
      configuredEnabled: cfg.enabled === true,
      operationalConfirmed: cfg.operationalConfirmed === true,
      openPositions: Array.isArray(runtime.openPositions) ? runtime.openPositions.length : 0,
      controlSource: String(cfg.operationalControlSource || 'unknown'),
      marketStreamConnected: Boolean(ws && ws.readyState === 1)
    });
  }

  function saveAll() {
    safeWrite(CFG_KEY, cfg);
    safeWrite(STATE_KEY, runtime);
    updateHeaderBadge();
    publishRuntimeStatus(false);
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
    if (PAPER_TEST_UNLIMITED_ENTRIES) cfg.maxOpenPositions = 0;
    else if (Number.isFinite(Number(risk.maxOpenPositions))) cfg.maxOpenPositions = Number(risk.maxOpenPositions);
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
    cfg.requireLtbBreak = strategy.requireLtbBreak === true;
    cfg.requireMedian20 = strategy.requireMedian20 !== false;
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
          status: applied.operationalConfirmed ? (remote.configRevision ? 'APPLIED' : 'APPLIED_LEGACY') : 'CONFIG_APPLIED_OPERATIONAL_UNCONFIRMED',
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
    if (!isManual && String(meta.sourcePipeline || '') === 'SUPER_PANEL_RADAR') {
      const decisionApi = root.EncryptosPaperTradeDecision;
      const control = root.EncryptosEngineControl && root.EncryptosEngineControl.getConfig
        ? root.EncryptosEngineControl.getConfig() : null;
      if (!decisionApi || typeof decisionApi.validateApproval !== 'function') {
        return { ok: false, reason: 'Contrato de decisão Paper Trade não carregado' };
      }
      const approval = decisionApi.validateApproval(meta.decision, {
        symbol: sym,
        configRevision: String(meta.configRevision || ''),
        configUpdatedAt: Number(control && control.updatedAt || 0)
      });
      if (!approval.ok) return approval;
    }
    if (runtime.openPositions.some((p) => p.symbol === sym)) return { ok: false, reason: `${sym} já aberta` };

    const sharedAccount = getUnifiedAccountSnapshot();
    const sharedOpenCount = Array.isArray(sharedAccount?.openPositions) ? sharedAccount.openPositions.length : runtime.openPositions.length;
    const maxOpen = Math.max(0, Number(cfg.maxOpenPositions ?? 6) || 0);
    if (maxOpen > 0 && sharedOpenCount >= maxOpen) return { ok: false, reason: 'Limite de posições abertas (' + sharedOpenCount + '/' + maxOpen + ')'};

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
      // Last-mile guard for automated AutoLoop signals: require the same Desk filter evidence
      // that was checked before the signal was emitted. Manual orders remain an explicit override.
      if (['RADAR_AUTO_LOOP', 'SUPER_PANEL_RADAR'].includes(meta.sourcePipeline) && cfg.requireLtbBreak === true && meta.ltbBroken !== true) {
        return { ok: false, reason: 'LTB obrigatória não confirmada pelo Desk (TF atual/1H/4H)' };
      }
      if (['RADAR_AUTO_LOOP', 'SUPER_PANEL_RADAR'].includes(meta.sourcePipeline) && cfg.requireMedian20 !== false && meta.aboveMedian20 !== true) {
        return { ok: false, reason: 'Mediana 20 obrigatória: candle fechado abaixo da mediana' };
      }
      if (runtime.pauseUntilTs > Date.now()) {
        return { ok: false, reason: `Pausa disciplinar (${Math.ceil((runtime.pauseUntilTs - Date.now()) / 60000)}m)` };
      }
      const shared = getUnifiedAccountSnapshot();
      const ddPct = shared && Number.isFinite(Number(shared.dailyPnlPct))
        ? Number(shared.dailyPnlPct)
        : ((runtime.equity - runtime.dayStartEquity) / Math.max(1, runtime.dayStartEquity)) * 100;
      const tradesToday = shared && Number.isFinite(Number(shared.tradesToday))
        ? Number(shared.tradesToday)
        : runtime.tradesToday;
      const maxTrades = Math.min(
        Number(cfg.maxTradesShift) || 3,
        Number(shared && shared.maxTradesPerDay) || Number(cfg.maxTradesShift) || 3
      );
      if (ddPct <= -Math.abs(Number(cfg.maxDailyDdPct) || 1.5)) return { ok: false, reason: `Disjuntor diário da conta (${ddPct.toFixed(2)}%)` };
      if (maxTrades > 0 && tradesToday >= maxTrades) return { ok: false, reason: `Limite de trades da conta (${tradesToday}/${maxTrades})` };
      if (Date.now() - (runtime.cooldownMap[sym] || 0) < (Number(cfg.cooldownMin) || 45) * 60000) return { ok: false, reason: 'Cooldown ativo' };

      const oiVal = Number(meta?.oiTrend);
      if (Number(cfg.minOiTrend) > 0 && Number.isFinite(oiVal) && oiVal < Number(cfg.minOiTrend)) {
        return { ok: false, reason: `OI_Trend ${oiVal.toFixed(2)} abaixo de ${cfg.minOiTrend}` };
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
    const eq = Math.max(10, Number.isFinite(sharedEquity) && sharedEquity > 0
      ? sharedEquity
      : (Number(runtime.equity) || Number(cfg.capital) || 1000));
    const unitRisk = Math.abs(entry - stop) + entry * COST_PCT;
    const riskPct = Math.max(0.05, Math.min(3, Number(cfg.riskPct) || 0.5));
    const riskUsd = eq * (riskPct / 100);
    const maxLev = Math.max(1, Math.min(50, Number(cfg.maxLevCap) || Number(cfg.leverage) || 3));
    const lev = Math.max(1, Math.min(maxLev, Number(customLev) || Number(cfg.leverage) || maxLev));
    const rawQty = unitRisk > 0 ? riskUsd / unitRisk : 0;
    const maxQty = (eq * maxLev) / entry;
    const qty = Math.max(0, Math.min(rawQty, maxQty));
    const notional = qty * entry;
    return { qty, notional, marginUsd: notional / lev, leverage: lev, riskUsd: qty * unitRisk };
  }

  function openPaperPosition(rawOrder, opts) {
    const options = opts || {};
    const symbol = String(rawOrder?.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sideRaw = String(rawOrder?.side || 'LONG').toUpperCase();
    const side = (sideRaw === 'SHORT' || sideRaw === 'SELL') ? 'SHORT' : 'LONG';
    const entry = Number(rawOrder?.entry || rawOrder?.price || livePrices[symbol]);
    if (!symbol || !Number.isFinite(entry) || entry <= 0) return { ok: false, reason: 'Entrada ausente' };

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
      sourcePipeline: String(rawOrder?.sourcePipeline || options.sourcePipeline || ''),
      decision: rawOrder?.decision || null,
      configRevision: String(rawOrder?.configRevision || ''),
      ltbBroken: rawOrder?.ltbBroken === true || rawOrder?.deskFilterEvidence?.ltbBroken === true,
      aboveMedian20: rawOrder?.aboveMedian20 === true || rawOrder?.deskFilterEvidence?.aboveMedian20 === true,
      strategyKey: rawOrder?.strategyKey ?? rawOrder?.strategy?.key,
      strategyName: rawOrder?.strategyName ?? rawOrder?.strategy?.name,
      isRootEntry: Boolean(rawOrder?.isRootEntry ?? rawOrder?.route?.isRootEntry ?? rawOrder?.signalAudit?.route?.isRootEntry ?? /^E1(?:_|\b)/i.test(String(rawOrder?.strategyKey || rawOrder?.strategyName || rawOrder?.strategy?.name || '')))
    }, Boolean(options.manual));

    if (!guard.ok) {
      if (options.manual) notifyToast(`🛑 ${guard.reason}`, 'warn');
      return guard;
    }

    const requestedLev = Number(rawOrder?.leverage) || Number(cfg.leverage) || 10;
    const lev = cfg.leverageMode === 'FIXED'
      ? Math.max(1, Math.min(50, Number(cfg.leverage) || 10))
      : Math.max(1, Math.min(Number(cfg.leverage) || 10, requestedLev));
    const defDist = cfg.mode === 'PRESET_10X' ? (entry * (0.985 / lev)) : (entry * 0.015);
    let stop = Number(rawOrder?.stop);
    const stopMode = String(cfg.stopMode || rawOrder?.stopMode || 'STRUCTURAL').toUpperCase();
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
    const hardMaxStopPct = Math.max(0.25, Number(cfg.maxStopPct) || Number(rawOrder?.maxStopPct) || 15);
    if (actualStopPct > hardMaxStopPct + 1e-9) return { ok: false, reason: 'Stop estrutural excede limite global (' + actualStopPct.toFixed(2) + '% > ' + hardMaxStopPct.toFixed(2) + '%)' };
    const stopModeApplied = stopMode === 'ATR' && !(atrPct > 0) ? 'STRUCTURAL_FALLBACK_NO_ATR' : stopMode;

    const rDist = Math.abs(entry - stop);
    const planDir = side === 'LONG' ? 1 : -1;
    const stopWasOverridden = stopDistPct !== null;
    const liq1 = !stopWasOverridden && Number(rawOrder?.liq1) > 0 ? Number(rawOrder.liq1) : entry + planDir * rDist * 1.4;
    const liq2 = !stopWasOverridden && Number(rawOrder?.liq2) > 0 ? Number(rawOrder.liq2) : entry + planDir * rDist * 2.6;
    const target = !stopWasOverridden && Number(rawOrder?.target) > 0 ? Number(rawOrder.target) : entry + planDir * rDist * 4.5;

    const sz = computeSizing(entry, stop, lev);
    if (sz.qty <= 0) return { ok: false, reason: 'Lote zero' };

    const pos = {
      id: `PB_${symbol}_${Date.now()}`,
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
      qtyInitial: sz.qty,
      qtyOpen: sz.qty,
      notionalInitial: sz.notional,
      marginUsd: sz.marginUsd,
      leverage: sz.leverage,
      stopMode: stopModeApplied,
      stopModeApplied,
      stopDistPct: Number(((Math.abs(entry - stop) / entry) * 100).toFixed(3)),
      partialTakePct: Number.isFinite(Number(cfg.partialTakePct)) ? Number(cfg.partialTakePct) : 25,
      partialTriggerRoePct: Number.isFinite(Number(cfg.partialTriggerRoePct)) ? Number(cfg.partialTriggerRoePct) : 0,
      hitPartialTrigger: false,
      maxFavorableAt: 0,
      maxAdverseAt: 0,
      maxFavorableSource: null,
      maxAdverseSource: null,
      extremaSource: 'BINANCE_MINITICKER',
      lastRangeCandleAt: 0,
      stopTriggerPrice: null,
      stopObservedPrice: null,
      stopGapPct: null,
      stopTriggeredAt: 0,
      stopFillModel: null,
      engineControlUpdatedAt: Number(cfg.engineControlUpdatedAt || 0),
      engineControlSnapshot: root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null,
      signalAudit: rawOrder?.signalAudit && typeof rawOrder.signalAudit === 'object' ? JSON.parse(JSON.stringify(rawOrder.signalAudit)) : null,
      deskFilterEvidence: rawOrder?.deskFilterEvidence && typeof rawOrder.deskFilterEvidence === 'object'
        ? JSON.parse(JSON.stringify(rawOrder.deskFilterEvidence))
        : { ltbBroken: rawOrder?.ltbBroken === true, ltbBreakTimeframes: Array.isArray(rawOrder?.ltbBreakTimeframes) ? rawOrder.ltbBreakTimeframes.slice(0, 3) : [], aboveMedian20: rawOrder?.aboveMedian20 === true },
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
      strategyKey: root.EncryptosMegaBrainContract?.normalizeStrategyKey(rawOrder?.strategyKey || rawOrder?.strategyBucket || rawOrder?.bucket || rawOrder?.strategy?.key) || null,
      strategyBucket: String(rawOrder?.strategyBucket || rawOrder?.bucket || rawOrder?.strategyKey || rawOrder?.strategy?.key || ''),
      vec16: Array.isArray(rawOrder?.vec16 || rawOrder?.signalAudit?.vec16 || rawOrder?.audit12?.vec16) && (rawOrder?.vec16 || rawOrder?.signalAudit?.vec16 || rawOrder?.audit12?.vec16).length === 16 && (rawOrder?.vec16 || rawOrder?.signalAudit?.vec16 || rawOrder?.audit12?.vec16).every((v) => Number.isFinite(Number(v)))
        ? (rawOrder.vec16 || rawOrder.signalAudit?.vec16 || rawOrder.audit12?.vec16).map((v) => Number(v)) : null,
      agentVotes: root.EncryptosMegaBrainContract?.normalizeAgentVotes(rawOrder?.agentVotes || rawOrder?.audit12?.agents || rawOrder?.signalAudit?.agents) || null,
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

    runtime.openPositions.unshift(pos);
    runtime.tradesToday += 1;
    runtime.cooldownMap[symbol] = Date.now();
    livePrices[symbol] = entry;
    saveAll();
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
    const grossUsd = side === 'LONG' ? (exitPx - entry) * qty : (entry - exitPx) * qty;
    const feesUsd = (((entry + exitPx) * 0.5) * qty * COST_PCT);
    return { grossUsd, feesUsd, netUsd: grossUsd - feesUsd };
  }

  function calcLegNetUsd(side, entry, exitPx, qty) {
    return calcLegBreakdown(side, entry, exitPx, qty).netUsd;
  }

  function lockBreakEven(pos) {
    const bePx = pos.side === 'LONG' ? pos.entry * (1 + COST_PCT) : pos.entry * (1 - COST_PCT);
    if ((pos.side === 'LONG' && bePx > pos.stop) || (pos.side === 'SHORT' && bePx < pos.stop)) pos.stop = bePx;
    pos.beLocked = true;
    return bePx;
  }

  function realizePartial(pos, step, price, observedRoePct) {
    const pct = Number.isFinite(Number(pos.partialTakePct)) ? Number(pos.partialTakePct) : 25;
    const qty = TRADE_AUDIT.calculatePartialQuantity(pos.qtyInitial, pos.qtyOpen, pct);
    if (!Number.isFinite(qty) || qty <= 0) return null;
    const leg = calcLegBreakdown(pos.side, pos.entry, price, qty);
    pos.qtyOpen = Math.max(0, pos.qtyOpen - qty);
    pos.realizedUsd = (Number(pos.realizedUsd) || 0) + leg.netUsd;
    pos.realizedGrossUsd = (Number(pos.realizedGrossUsd) || 0) + leg.grossUsd;
    pos.feesUsd = (Number(pos.feesUsd) || 0) + leg.feesUsd;
    pos.partials = Array.isArray(pos.partials) ? pos.partials : [];
    pos.partials.push({
      step: String(step), price: price, qty: qty, grossUsd: leg.grossUsd,
      feesUsd: leg.feesUsd, netUsd: leg.netUsd,
      triggerRoePct: String(step) === 'ROE_PARTIAL' && Number.isFinite(Number(pos.partialTriggerRoePct)) ? Number(pos.partialTriggerRoePct) : null,
      observedRoePct: Number.isFinite(Number(observedRoePct)) ? Number(observedRoePct) : null,
      at: Date.now()
    });
    runtime.equity += leg.netUsd;
    return leg;
  }

  function closeIfFullyReduced(pos, price) {
    const remaining = Number(pos && pos.qtyOpen);
    if (!Number.isFinite(remaining) || remaining > 1e-12) return false;
    closePaperPosition(pos.id, price, '🪜 ESCADA 100% REALIZADA');
    return true;
  }

  function evaluatePositionTick(pos, price) {
    if (!Number.isFinite(price) || price <= 0) return;
    pos.lastPrice = price;
    const rawMovePct = pos.side === 'LONG' ? ((price - pos.entry) / pos.entry) * 100 : ((pos.entry - price) / pos.entry) * 100;
    const roePct = rawMovePct * pos.leverage;
    // Tick extrema remain useful between REST candle-range refreshes.
    const now = Date.now();
    if (rawMovePct > (Number(pos.maxFavorablePct) || 0)) {
      pos.maxFavorablePct = Number(rawMovePct.toFixed(4));
      pos.maxFavorableAt = now;
      pos.maxFavorableSource = 'BINANCE_MINITICKER';
      pos.extremaSource = 'BINANCE_MINITICKER';
    }
    if (rawMovePct < 0 && Math.abs(rawMovePct) > (Number(pos.maxAdversePct) || 0)) {
      pos.maxAdversePct = Number(Math.abs(rawMovePct).toFixed(4));
      pos.maxAdverseAt = now;
      pos.maxAdverseSource = 'BINANCE_MINITICKER';
      pos.extremaSource = 'BINANCE_MINITICKER';
    }

    if ((pos.side === 'LONG' && price <= pos.stop) || (pos.side === 'SHORT' && price >= pos.stop)) {
      pos.stopTriggerPrice = Number(pos.stop);
      pos.stopObservedPrice = Number(price);
      pos.stopGapPct = Number((pos.side === 'LONG'
        ? Math.max(0, ((pos.stop - price) / pos.stop) * 100)
        : Math.max(0, ((price - pos.stop) / pos.stop) * 100)).toFixed(4));
      pos.stopTriggeredAt = now;
      pos.stopFillModel = 'OBSERVED_MARKET_PRICE';
      closePaperPosition(pos.id, price, pos.beLocked ? '🛡️ STOP 0x0 / ESCADA' : '🛑 STOP LOSS');
      return;
    }

    if (!pos.beLocked && pos.beTriggerRoePct > 0 && roePct >= pos.beTriggerRoePct) {
      const bePx = lockBreakEven(pos);
      saveAll();
      if (cfg.notifyBe) {
        sendTelegram([
          `🛡️ <b>0x0 TRAVADO PÓS-CUSTOS — ${pos.symbol}</b>`,
          `📈 ROE bateu <b>${fmtSigned(roePct, 1, '%')}</b> @ <code>$${fmtPrice(price)}</code>`,
          `🔒 Stop protegido em <code>$${fmtPrice(bePx)}</code> (0,15% coberto)`
        ].join('\\n'), `BE_${pos.id}`);
      }
    }

    // Desk partialTriggerRoePct was loaded from Super Panel but previously never executed.
    // This realizes only the configured fraction and leaves the rest available for the surf runner.
    if (!pos.hitPartialTrigger && pos.partialTriggerRoePct > 0 && roePct >= pos.partialTriggerRoePct) {
      pos.hitPartialTrigger = true;
      const partial = realizePartial(pos, 'ROE_PARTIAL', price, roePct);
      const bePx = lockBreakEven(pos);
      if (closeIfFullyReduced(pos, price)) return;
      saveAll();
      if (partial && cfg.notifyBe) {
        sendTelegram(
          `💰 <b>PARCIAL POR ROE — ${pos.symbol}</b>\\nROE observado: <b>${fmtSigned(roePct, 1, '%')}</b>\\nParcial líquido: <b>${fmtSigned(partial.netUsd, 2, ' USD')}</b>\\nStop protegido em <code>$${fmtPrice(bePx)}</code>`,
          `ROE_PARTIAL_${pos.id}`
        );
      }
    }

    if (!pos.hitLiq1 && ((pos.side === 'LONG' && price >= pos.liq1) || (pos.side === 'SHORT' && price <= pos.liq1))) {
      pos.hitLiq1 = true;
      const partial = realizePartial(pos, 'LIQ1', price, roePct);
      lockBreakEven(pos);
      if (closeIfFullyReduced(pos, price)) return;
      saveAll();
      if (cfg.notifyBe) {
        sendTelegram(`🧲 <b>PARCIAL LIQ 1 — ${pos.symbol}</b>\\n💵 Realizado: <b>${fmtSigned(partial ? partial.netUsd : 0, 2, ' USD')}</b> | Stop: <code>$${fmtPrice(pos.stop)}</code>`, `L1_${pos.id}`);
      }
    }

    if (!pos.hitLiq2 && pos.qtyOpen > 0 && ((pos.side === 'LONG' && price >= pos.liq2) || (pos.side === 'SHORT' && price <= pos.liq2))) {
      pos.hitLiq2 = true;
      const partial = realizePartial(pos, 'LIQ2', price, roePct);
      if ((pos.side === 'LONG' && pos.liq1 > pos.stop) || (pos.side === 'SHORT' && pos.liq1 < pos.stop)) pos.stop = pos.liq1;
      if (closeIfFullyReduced(pos, price)) return;
      saveAll();
      if (cfg.notifyBe) {
        sendTelegram(`🪜 <b>PARCIAL LIQ 2 + STOP ESCADA — ${pos.symbol}</b>\\n💵 Parcial líquido: <b>${fmtSigned(partial ? partial.netUsd : 0, 2, ' USD')}</b> | Novo Stop: <code>$${fmtPrice(pos.stop)}</code>`, `L2_${pos.id}`);
      }
    }

    if (pos.qtyOpen > 0 && ((pos.side === 'LONG' && price >= pos.target) || (pos.side === 'SHORT' && price <= pos.target))) {
      closePaperPosition(pos.id, price, '🌊 ALVO SURF MÁXIMO');
    }
  }

  function auditLiveVacuumFromEassets() {
    runtime.openPositions.forEach((pos) => {
      if (pos.vacuumWarned) return;
      const c = latestCoins[pos.symbol];
      const px = livePrices[pos.symbol] || pos.lastPrice;
      if (!c || !px) return;
      const movePct = pos.side === 'LONG' ? ((px - pos.entry) / pos.entry) * 100 : ((pos.entry - px) / pos.entry) * 100;
      if (movePct < 1.2) return;

      const rsi5 = Number(c['rsi:5m'] ?? c.rsi);
      const oi5 = Number(c['oi_trend:5m'] ?? c.oi_trend);
      const lsr5 = Number(c['lsr_trend:5m'] ?? c.lsr_trend);
      const isLongVac = pos.side === 'LONG' && rsi5 >= 74 && oi5 <= 0 && lsr5 > 0;
      const isShortVac = pos.side === 'SHORT' && rsi5 <= 26 && oi5 <= 0 && lsr5 < 0;

      if (isLongVac || isShortVac) {
        pos.vacuumWarned = true;
        if (cfg.autoTightenVacuum) {
          const lockPx = pos.side === 'LONG' ? pos.entry + (px - pos.entry) * 0.68 : pos.entry - (pos.entry - px) * 0.68;
          if ((pos.side === 'LONG' && lockPx > pos.stop) || (pos.side === 'SHORT' && lockPx < pos.stop)) {
            pos.stop = lockPx;
            pos.beLocked = true;
          }
        }
        saveAll();
        if (cfg.notifyVacuum) {
          sendTelegram([
            `⚠️ <b>VÁCUO DE LIQUIDEZ / EXAUSTÃO — ${pos.symbol}</b>`,
            `📊 RSI 5m: <b>${rsi5.toFixed(1)}</b> • OI_Trend parou (<b>${oi5.toFixed(2)}</b>) • Varejo entrando contra`,
            `🔒 Stop apertado em escada para <code>$${fmtPrice(pos.stop)}</code>`
          ].join('\n'), `VAC_${pos.id}`);
        }
      }
    });
  }

  function closePaperPosition(posId, exitPxRaw, reason) {
    const idx = runtime.openPositions.findIndex((p) => p.id === posId);
    if (idx === -1) return null;
    const pos = runtime.openPositions[idx];
    const exitPx = Number(exitPxRaw) || Number(pos.lastPrice) || pos.entry;
    const remainingLeg = pos.qtyOpen > 0
      ? calcLegBreakdown(pos.side, pos.entry, exitPx, pos.qtyOpen)
      : { grossUsd: 0, feesUsd: 0, netUsd: 0 };
    const totalNet = Number(((Number(pos.realizedUsd) || 0) + remainingLeg.netUsd).toFixed(2));
    const hasLegacyPartials = Array.isArray(pos.partials) && pos.partials.length > 0;
    const hasPriorGross = pos.realizedGrossUsd !== null && pos.realizedGrossUsd !== undefined && pos.realizedGrossUsd !== '' && Number.isFinite(Number(pos.realizedGrossUsd));
    const hasPriorFees = pos.feesUsd !== null && pos.feesUsd !== undefined && pos.feesUsd !== '' && Number.isFinite(Number(pos.feesUsd));
    const priorGross = hasPriorGross ? Number(pos.realizedGrossUsd) : (hasLegacyPartials ? null : 0);
    const priorFees = hasPriorFees ? Number(pos.feesUsd) : (hasLegacyPartials ? null : 0);
    const totalGross = priorGross === null ? null : Number((priorGross + remainingLeg.grossUsd).toFixed(2));
    const totalFees = priorFees === null ? null : Number((priorFees + remainingLeg.feesUsd).toFixed(2));
    runtime.equity += remainingLeg.netUsd;

    if (totalNet < -0.05) {
      runtime.consecutiveLosses += 1;
      if (runtime.consecutiveLosses >= 2) runtime.pauseUntilTs = Date.now() + 60 * 60000;
    } else if (totalNet > 0.05) {
      runtime.consecutiveLosses = 0;
    }

    const initialQty = Number(pos.qtyInitial) || Number(pos.qtyOpen) || 0;
    const rec = {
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
      deskFilterEvidence: pos.deskFilterEvidence || null,
      engineControlSnapshot: pos.engineControlSnapshot || null,
      stopModeApplied: pos.stopModeApplied || pos.stopMode || 'Não capturado',
      signalReasons: Array.isArray(pos.signalReasons) ? pos.signalReasons.slice(0, 12) : [],
      symbol: pos.symbol,
      tf: pos.tf,
      side: pos.side,
      leverage: pos.leverage,
      strategyName: pos.strategyName,
      strategyKey: pos.strategyKey || null,
      strategyBucket: pos.strategyBucket || null,
      vec16: Array.isArray(pos.vec16) ? pos.vec16.slice(0, 16) : null,
      agentVotes: Array.isArray(pos.agentVotes) ? pos.agentVotes.map((a) => ({ ...a })) : null,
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
      maxWavePct: Number((pos.maxFavorablePct || 0).toFixed(4)),
      maxAdversePct: Number((pos.maxAdversePct || 0).toFixed(4)),
      maxFavorableAt: Number(pos.maxFavorableAt) || null,
      maxAdverseAt: Number(pos.maxAdverseAt) || null,
      extremaSource: pos.extremaSource || 'TICK_ONLY',
      maxFavorableSource: pos.maxFavorableSource || null,
      maxAdverseSource: pos.maxAdverseSource || null,
      lastRangeCandleAt: Number(pos.lastRangeCandleAt) || null,
      partialTakePct: Number.isFinite(Number(pos.partialTakePct)) ? Number(pos.partialTakePct) : null,
      partialTriggerRoePct: Number.isFinite(Number(pos.partialTriggerRoePct)) ? Number(pos.partialTriggerRoePct) : null,
      hitPartialTrigger: Boolean(pos.hitPartialTrigger),
      qtyPartialClosed: Number((initialQty - (Number(pos.qtyOpen) || 0)).toFixed(8)),
      partialNetUsd: Number((Array.isArray(pos.partials) ? pos.partials.reduce((sum, part) => sum + (Number(part.netUsd) || 0), 0) : 0).toFixed(4)),
      stopTriggerPrice: Number(pos.stopTriggerPrice) || null,
      stopObservedPrice: Number(pos.stopObservedPrice) || null,
      stopGapPct: pos.stopGapPct !== null && pos.stopGapPct !== undefined && Number.isFinite(Number(pos.stopGapPct)) ? Number(pos.stopGapPct) : null,
      stopTriggeredAt: Number(pos.stopTriggeredAt) || null,
      stopFillModel: pos.stopFillModel || null,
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
    rec.accountingAudit = TRADE_AUDIT.auditClosedTrade(rec);

    runtime.openPositions.splice(idx, 1);
    runtime.journal.unshift(rec);
    if (runtime.journal.length > 400) runtime.journal.length = 400;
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
    return rec;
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
          runtime.openPositions.filter((p) => p.symbol === d.s).forEach((p) => evaluatePositionTick(p, px));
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
          runtime.openPositions.filter((p) => p.symbol === sym).forEach((p) => evaluatePositionTick(p, px));
          root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { symbol: sym } }));
        }
      } catch (_) {}
    }
    updateLiveRowsDom();
  }

  // Observed extrema do not trigger stops: this candle feed only improves MFE/MAE evidence.
  async function pollRangeExtrema() {
    const positions = Array.isArray(runtime.openPositions) ? runtime.openPositions.slice() : [];
    const symbols = Array.from(new Set(positions.map((p) => p.symbol).filter(Boolean)));
    if (!symbols.length || typeof fetch !== 'function') return;
    let changed = false;
    for (const sym of symbols) {
      try {
        const response = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(sym)}&interval=1m&limit=3`);
        if (!response || !response.ok) continue;
        const rows = await response.json();
        if (!Array.isArray(rows)) continue;
        const matching = runtime.openPositions.filter((p) => p.symbol === sym);
        for (const pos of matching) {
          for (const row of rows) {
            if (!Array.isArray(row) || row.length < 5) continue;
            const candleAt = Number(row[0]);
            if (!Number.isFinite(candleAt) || candleAt <= 0) continue;
            if (TRADE_AUDIT.updateExtrema(pos, Number(row[2]), Number(row[3]), candleAt, 'BINANCE_1M_KLINE')) changed = true;
          }
        }
      } catch (_) {
        // Missing range data degrades excursion coverage only; it never alters position management.
      }
    }
    if (changed) {
      saveAll();
      root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { rangeExtremaUpdated: true } }));
    }
  }

  function checkPendingOrderBridge() {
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
    const result = openPaperPosition(ord, { manual: false, source: 'Ponte Ativa Chart/Backtest' });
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
      'Source_Pipeline', 'Signal_ID', 'Signal_Cycle', 'Signal_TS', 'Signal_Score', 'Signal_Score_Raw',
      'Signal_Score_Minimo', 'ML_Prob', 'Stop_Mode', 'MFE_Source', 'MFE_At', 'MAE_Source', 'MAE_At',
      'Partial_Take_Pct', 'Partial_Trigger_ROE_Pct', 'Partial_Qty_Closed', 'Partial_Net_USD',
      'Partials_JSON', 'Accounting_Audit', 'Stop_Trigger_Price', 'Stop_Observed_Price',
      'Stop_Gap_Pct', 'Stop_Fill_Model', 'Liquidity_Evidence_JSON', 'Signal_Reasons_JSON'
    ];
    const escCsv = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = runtime.journal.map((j) => [
      j.id, 'Paper Bot Radar', j.openedAt, j.closedAt, j.symbol, j.tf, j.side, j.leverage,
      j.strategyName, j.entry, j.initialStop, j.finalStop, j.liq1, j.liq2, j.target,
      j.qtyInitial, j.qtyClosed, j.notionalInitial, j.marginUsd, j.grossUsd, j.feesUsd, j.netUsd,
      j.netPct, j.roePct, j.maxWavePct, j.maxAdversePct, j.partialCount, j.reason, j.telegramEntryStatus,
      j.sourcePipeline, j.signalId, j.signalCycle, j.signalTs, j.signalScore, j.signalScoreRaw,
      j.signalScoreThreshold, j.signalMlProb, j.stopModeApplied, j.maxFavorableSource || j.extremaSource, j.maxFavorableAt,
      j.maxAdverseSource || j.extremaSource, j.maxAdverseAt, j.partialTakePct, j.partialTriggerRoePct, j.qtyPartialClosed, j.partialNetUsd,
      JSON.stringify(j.partials || []), JSON.stringify(j.accountingAudit || {}),
      j.stopTriggerPrice, j.stopObservedPrice, j.stopGapPct, j.stopFillModel,
      JSON.stringify(j.deskFilterEvidence || {}), JSON.stringify(j.signalReasons || [])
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
    const liquidity = audit.liquidity && typeof audit.liquidity === 'object'
      ? audit.liquidity
      : (pos.deskFilterEvidence?.liquidityDecision || {});
    const liquidityAgeSec = liquidity.ageMs !== null && liquidity.ageMs !== undefined && Number.isFinite(Number(liquidity.ageMs)) ? Number((Number(liquidity.ageMs) / 1000).toFixed(1)) : null;
    const liquiditySources = Array.isArray(liquidity.sources) && liquidity.sources.length ? liquidity.sources.join(', ') : liquidity.sourceCount;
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
      cell('MFE %',pos.maxWavePct ?? pos.maxFavorablePct) + cell('MAE %',pos.maxAdversePct) +
      cell('Fonte MFE',pos.maxFavorableSource || pos.extremaSource) + cell('Fonte MAE',pos.maxAdverseSource || pos.extremaSource) +
      cell('Auditoria P&L',pos.accountingAudit?.status) + cell('Diferença contábil USD',pos.accountingAudit?.differenceUsd) +
      cell('Stop gatilho',pos.stopTriggerPrice) + cell('Preço observado',pos.stopObservedPrice) + cell('Gap stop %',pos.stopGapPct) +
      cell('EMA29 distância %',metrics.distEma29Pct) + cell('Risco %',pos.engineControlSnapshot?.risk?.riskPerTradePct) +
      cell('TF macro primário',macro.primary?.timeframe || layers.macroPrimaryTf) + cell('Viés macro primário',macro.primary?.bias) +
      cell('TF macro secundário',macro.secondary?.timeframe || layers.macroSecondaryTf) + cell('Viés macro secundário',macro.secondary?.bias) +
      cell('Confirmação',macro.confirmation?.timeframe || layers.confirmationTf) + cell('Entrada TF',pos.tf || layers.entryTf) +
      cell('Stop plano',plan.stop) + cell('Alvo plano',plan.target) +
      cell('Liquidez na entrada',liquidity.status) + cell('Fontes L2',liquiditySources) +
      cell('Profundidade ±2% USD',liquidity.depth2PctUsd) + cell('Idade snapshot (s)',liquidityAgeSec) +
      cell('Corredor até parede (R)',liquidity.corridorRR) + cell('Parede firme USD',liquidity.nearestFirmWall?.usd) +
      cell('Air pocket',liquidity.airPocket ? 'FAVORÁVEL' : 'Não detectado') +
      cell('Vácuo de exaustão',liquidity.exhaustionVacuum ? 'DETECTADO' : 'Não detectado') + '</div>' +
      '<div style="margin-top:10px;padding:10px;background:#111116;border:1px solid #292932;border-radius:9px"><strong style="font-size:11px">Liquidez · diagnóstico</strong><div style="font-size:10px;color:#c5c5ce;margin-top:6px;line-height:1.5">' + esc(liquidity.reason || 'Liquidez não capturada nesta operação.') + '</div></div>' +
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
      openPaperPosition({ symbol: 'BTCUSDT', tf: '15m', side: 'LONG', entry: px, leverage: cfg.leverage, strategyName: 'Simulação Ao Vivo WS' }, { manual: true });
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
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-ptg-cl');
        const pos = runtime.openPositions.find((x) => x.id === id);
        closePaperPosition(id, pos ? (livePrices[pos.symbol] || pos.lastPrice || pos.entry) : 0, '🖐️ FECHAMENTO MANUAL');
      });
    });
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
    publishRuntimeStatus(true);
    setInterval(() => publishRuntimeStatus(true), 15000);
    refreshOperationalConfig();
    setInterval(refreshOperationalConfig, 30000);
    root.addEventListener('eq94:eassets-data', (ev) => {
      const coins = ev?.detail?.coins || ev?.detail?.data || {};
      if (coins && typeof coins === 'object') {
        latestCoins = coins;
        auditLiveVacuumFromEassets();
      }
    });
    root.addEventListener('eq2:auto-signal', (ev) => {
      if (!cfg.autoFromLoop) return;
      const d = ev?.detail || {};
      const sig = d.signal || d.hit || d;
      const plan = sig.livePlan || sig.tacticalPlan || sig.plan || sig;
      openPaperPosition({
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
        deskFilterEvidence: sig.deskFilterEvidence || null,
        ltbBroken: sig.ltbBroken === true,
        ltbBreakTimeframes: Array.isArray(sig.ltbBreakTimeframes) ? sig.ltbBreakTimeframes.slice(0, 3) : [],
        aboveMedian20: sig.aboveMedian20 === true,
        tradesMedianRatio: sig.tradesMedianRatio,
        volumeMedianRatio: sig.volumeMedianRatio,
        tps1: sig.tps1,
        symbol: sig.symbol,
        tf: sig.tf || '15m',
        phase: sig.phase || sig.setupPhase || sig.signalAudit?.phase || sig.audit?.phase,
        strategyKey: sig.strategyKey || sig.strategyBucket || sig.bucket || sig.strategy?.key,
        strategyBucket: sig.strategyBucket || sig.bucket || sig.strategyKey || sig.strategy?.key,
        vec16: sig.vec16 || sig.signalAudit?.vec16 || sig.audit12?.vec16,
        agentVotes: sig.agentVotes || sig.audit12?.agents || sig.signalAudit?.agents,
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
    root.addEventListener('storage', (ev) => { if (ev.key === PENDING_ORDER_KEY) checkPendingOrderBridge(); });

    // Processa ordem recente que já estava na Ponte quando a tela foi carregada.
    // Ordens antigas são mantidas para revisão, mas nunca executadas automaticamente.
    setInterval(checkPendingOrderBridge, 1600);
    setInterval(pollRestFallback, 12000);
    setInterval(pollRangeExtrema, 30000);
    ensureLiveStreams();
    if (runtime.openPositions.length) {
      pollRestFallback();
      pollRangeExtrema();
    }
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
    resetDailyCounters
  };
})(window);

/**
 * ENCRYPTOS QUANT v5 — SUITE TERMINAL INTEGRADA À PERP DESK (APOSENTADORIA DO ANTIGO INDEX)
 * Arquivo Oficial: js/ui/desk-terminal-suite.js (v5.1.0)
 * Global / Node:   window.EncryptosDeskSuite
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * O que este módulo adiciona à Perp Desk (novo index.html no Jeito B) sem poluir a tela:
 *  1. PONTE 4D (eq5_pending_4d_order), CALCULADORA DETERMINÍSTICA & GUARDIÃO DE RISCO:
 *     - Recebe automaticamente ordens enviadas pelo chart.html e pelo backtest.html;
 *     - Calcula lote exato pós-custos reais de 0,15% (0,10% Taker + 0,05% slippage):
 *       Q = (C * R%) / (|Entrada - Stop| + Entrada * 0,0015);
 *     - Aplica disjuntores determinísticos (-1,5% DD diário, 2 stops seguidos, máx 3 trades/turno
 *       e veto de Funding >= +0,045% no Long), copia ticket pronto p/ Binance Futures e mantém
 *       eq5_risk_paperbot_state_v1 sincronizado com o backtest.html e com champion-playbook-engine.js.
 *  2. TELEMETRIA DE FITA AO VIVO NA MOEDA EM FOCO (FUNDING + TPS/s + CVD SESSÃO):
 *     - Sincroniza Funding Rate de todos os perpétuos USD-M (premiumIndex) e abre stream @aggTrade
 *       exclusivo da moeda selecionada medindo negócios/segundo reais e saldo agressor Taker ($ CVD).
 *  3. DOSSIÊ OPERACIONAL OBRIGATÓRIO DE 12 PONTOS (3ª ABA SOB DEMANDA):
 *     - Adiciona a aba "Dossiê 12p" ao lado de "Caixa-Preta 24h" e "Book 6-Ex", separando estritamente
 *       [DADO OBSERVADO], [INTERPRETAÇÃO], [HIPÓTESE], [CONFIRMAÇÃO] e [INCERTEZA].
 *  4. PONTE NATIVA COM USERSCRIPTS & CLOUD-SYNC + ORDENAÇÃO / PAGINAÇÃO 500+:
 *     - Expõe window.onEAssetsSync e escuta eq94:eassets-data, eq94:timeline-data e eq93:liquidity-pack;
 *     - Salva os últimos 5 snapshots em IndexedDB (EncryptosQuantTerminalDB_v5) p/ calcular ΔOI e ΔLSR.
 *  5. INGESTÃO DE CONTINGÊNCIA (COLAR JSON 1-TOQUE iOS / ARQUIVO) & EXPORTAÇÃO .CSV:
 *     - Integrada como 2ª aba limpa dentro da engrenagem (#btnCfg) + botão micro "CSV" na Curva Equity 24H.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosDeskSuite = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosDeskSuite = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '5.1.0';
  var RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
  var MASTER_STRAT_KEY = 'eq_active_panel_strategy_v1';
  var TERMINAL_DB_NAME = 'EncryptosQuantTerminalDB_v5';
  var MAX_IDB_SNAPSHOTS = 5;
  var ROUNDTRIP_COST_PCT = 0.15;
  var ROUNDTRIP_COST_DEC = 0.0015;
  var BE_LOCK_OFFSET_DEC = 0.0018;

  var SKIP_KEYS = new Set([
    'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols',
    'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount', 'format',
    'matrix', 'coins', 'data', 'stagessummary', 'stagescatalog', 'sessionticks',
    'updatediso', 'updatedat', 'version', 'count', 'total', 'ok', 'status'
  ]);

  var state = {
    booted: false,
    focusedSym: 'EDENUSDT',
    sortMode: 'bot_score',
    radarLimit: 60,
    fundingMap: {},
    lastFundingSyncTs: 0,
    prevSummaryMap: {},
    deltaMap: {},
    timelineBySym: {},
    externalWallsBySym: {},
    aggWs: null,
    aggSym: '',
    aggTradesWindow: [],
    liveTps: 0,
    liveCvdUsd: 0,
    liveBuyUsd: 0,
    liveSellUsd: 0,
    hudFlushTimer: null,
    fundingTimer: null,
    pendingDismissedTs: 0,
    cfgTab: 'bot',
    riskState: loadRiskAndPaperState()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE, ZERO ALERT/CONFIRM/PROMPT)
   * ========================================================================= */
  function safeLsGet(key, fallback) {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      }
    } catch (_) {}
    return fallback;
  }

  function safeLsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function safeLsRemove(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (_) {}
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return 'EDENUSDT';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    if (v && typeof v === 'object' && Number.isFinite(Number(v.rate))) {
      return Number(v.rate);
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
  }

  function esc(str) {
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtUsdSigned(v) {
    var n = num(v, 0);
    var sign = n > 0 ? '+' : (n < 0 ? '-' : '');
    var a = Math.abs(n);
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return sign + '$' + (a / 1e3).toFixed(a >= 10000 ? 0 : 1) + 'K';
    return sign + '$' + Math.round(a);
  }

  function fmtSign(v, dec, suf) {
    var n = num(v, 0);
    return (n >= 0 ? '+' : '') + n.toFixed(dec === undefined ? 2 : dec) + (suf || '');
  }

  function getBridge() {
    return (root && root.__EQ_DESK_BRIDGE__) ? root.__EQ_DESK_BRIDGE__ : null;
  }

  function notifyDesk(msg, tone) {
    var br = getBridge();
    if (br && typeof br.showIsland === 'function') {
      br.showIsland(msg, tone || 'ok');
      return;
    }
    if (typeof document === 'undefined') return;
    var box = document.getElementById('dynamicIsland');
    var txt = document.getElementById('diText');
    var dot = document.getElementById('diDot');
    if (box && txt) {
      txt.textContent = msg;
      if (dot) dot.className = 'pulse-dot' + (tone === 'warn' ? ' warn' : (tone === 'bad' ? ' off' : ''));
      box.classList.add('is-open');
      clearTimeout(box.__suiteTimer);
      box.__suiteTimer = setTimeout(function () { box.classList.remove('is-open'); }, 3200);
    }
  }

  async function copyTextSafe(text) {
    if (!text) return false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      if (typeof document !== 'undefined') {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;font-size:16px;';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var ok = document.execCommand('copy');
        ta.remove();
        return Boolean(ok);
      }
    } catch (_) {}
    return false;
  }

  function getActiveFocusedSymbol() {
    var br = getBridge();
    if (br && typeof br.getState === 'function') {
      var st = br.getState();
      if (st && st.sym) return normSym(st.sym);
    }
    if (typeof document !== 'undefined') {
      var el = document.getElementById('focusSymLbl');
      if (el && el.textContent) return normSym(el.textContent);
    }
    return state.focusedSym || 'EDENUSDT';
  }

  function getActiveEvaluation(sym) {
    var target = normSym(sym || getActiveFocusedSymbol());
    var br = getBridge();
    if (br && typeof br.evaluateSymbol === 'function') {
      try {
        var ev = br.evaluateSymbol(target);
        if (ev && ev.symbol) return ev;
      } catch (_) {}
    }
    var cloudCoins = (root && root.__ENCRYPTOS_CLOUD_LATEST__ && root.__ENCRYPTOS_CLOUD_LATEST__.coins) || {};
    var c = cloudCoins[target] || {};
    var px = num(c.price, 1);
    var oi5 = num(c['oi_trend:5m'], 0);
    var lsr5 = num(c['lsr:5m'], 1.2);
    var eb5 = num(c['exp_btc:5m'], 0);
    var tpsR = num(c.__tpsRatio, 1.2);
    var side = (lsr5 >= 1.85 && oi5 < 0) ? 'SHORT' : 'LONG';
    var stopDistPct = 1.5;
    var stopPx = side === 'LONG' ? px * (1 - stopDistPct / 100) : px * (1 + stopDistPct / 100);
    var bePx = side === 'LONG' ? px * 1.0135 : px * 0.9865;
    var targetPx = side === 'LONG' ? px * 1.062 : px * 0.938;
    return {
      symbol: target,
      price: px,
      side: side,
      trapLabel: side === 'SHORT' ? 'LONG TRAP ➔ SHORT' : 'SHORT TRAP ➔ LONG',
      score: 74,
      passedCount: 4,
      approved: false,
      subBotId: 'G1',
      immuneG5: false,
      leverage: 6,
      entry: px,
      stop: stopPx,
      stopDistPct: stopDistPct,
      expectedStopRoe: -9.9,
      beSpotPct: 1.35,
      bePrice: bePx,
      target: targetPx,
      netRR: 3.4,
      oi5: oi5,
      lsr5: lsr5,
      tpsR: tpsR,
      eb5: eb5,
      vetoReason: 'Leitura tática carregada'
    };
  }

  /* =========================================================================
   * 2. GUARDIÃO DETERMINÍSTICO DE RISCO, PONTE 4D & PAPER BOT LOCAL
   * ========================================================================= */
  function defaultRiskAndPaperState() {
    return {
      risk: {
        baseCapital: 10000,
        currentEquity: 10000,
        riskPerTradePct: 0.5,
        maxLevCap: 10,
        dailyPnlUsd: 0,
        dailyPnlPct: 0,
        tradesInShift: 0,
        maxTradesPerShift: 3,
        consecLosses: 0,
        maxConsecLosses: 2,
        maxDailyDdPct: 1.5,
        shiftStartedAt: Date.now()
      },
      positions: [],
      journal: []
    };
  }

  function loadRiskAndPaperState() {
    var base = defaultRiskAndPaperState();
    var saved = safeLsGet(RISK_STORE_KEY, null);
    if (!saved || typeof saved !== 'object') return base;
    return {
      risk: Object.assign({}, base.risk, saved.risk || {}),
      positions: Array.isArray(saved.positions) ? saved.positions : [],
      journal: Array.isArray(saved.journal) ? saved.journal : []
    };
  }

  function saveRiskAndPaperState() {
    safeLsSet(RISK_STORE_KEY, state.riskState);
  }

  function evaluateDeterministicGuard(sym, side) {
    var r = state.riskState.risk;
    var reasons = [];
    if (num(r.dailyPnlPct, 0) <= -Math.abs(num(r.maxDailyDdPct, 1.5))) {
      reasons.push('Disjuntor Diário atingido (' + fmtSign(r.dailyPnlPct, 2, '%') + ' <= -' + r.maxDailyDdPct + '%)');
    }
    if (num(r.consecLosses, 0) >= num(r.maxConsecLosses, 2)) {
      reasons.push('Trava de ' + r.consecLosses + ' stops seguidos no turno');
    }
    if (num(r.tradesInShift, 0) >= num(r.maxTradesPerShift, 3)) {
      reasons.push('Limite de ' + r.maxTradesPerShift + ' operações no turno atingido');
    }
    var fr = state.fundingMap[normSym(sym)];
    var cleanSide = String(side || 'LONG').toUpperCase();
    if (Number.isFinite(fr)) {
      if (cleanSide === 'LONG' && fr >= 0.00045) {
        reasons.push('Veto Absoluto de Funding no Topo (' + (fr * 100).toFixed(3) + '% >= +0.045%)');
      } else if (cleanSide === 'SHORT' && fr <= -0.00075) {
        reasons.push('Alerta Funding Negativo Extremo p/ Short (' + (fr * 100).toFixed(3) + '%)');
      }
    }
    return {
      allowed: reasons.length === 0,
      reasons: reasons
    };
  }

  /**
   * Fórmula Determinística Oficial (Seção 1.6 & 5.1):
   * Q = (Capital * Risco%) / (|Entrada - Stop| + Entrada * 0,0015)
   */
  function computeDeterministicOrderMath(params) {
    var p = params || {};
    var sym = normSym(p.symbol || getActiveFocusedSymbol());
    var side = String(p.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var capital = Math.max(10, num(p.capital, state.riskState.risk.currentEquity || 10000));
    var riskPct = clamp(num(p.riskPct, state.riskState.risk.riskPerTradePct || 0.5), 0.1, 5.0);
    var maxLev = clamp(num(p.maxLev, state.riskState.risk.maxLevCap || 10), 1, 25);
    var entry = Math.max(0, num(p.entry, 0));
    var stop = Math.max(0, num(p.stop, 0));
    var liq1 = Math.max(0, num(p.liq1, 0));
    var target = Math.max(0, num(p.target, 0));

    if (!(entry > 0) || !(stop > 0) || entry === stop) {
      return { valid: false, error: 'Defina preços válidos e distintos para Entrada e Stop.' };
    }
    if (side === 'LONG' && stop >= entry) {
      return { valid: false, error: 'No LONG, o Stop precisa ficar abaixo da Entrada.' };
    }
    if (side === 'SHORT' && stop <= entry) {
      return { valid: false, error: 'No SHORT, o Stop precisa ficar acima da Entrada.' };
    }

    var riskBudgetUsd = capital * (riskPct / 100);
    var stopDistAbs = Math.abs(entry - stop);
    var feeSlipPerUnit = entry * ROUNDTRIP_COST_DEC;
    var unitLossWithCosts = stopDistAbs + feeSlipPerUnit;

    var rawQty = riskBudgetUsd / unitLossWithCosts;
    var rawNotional = rawQty * entry;
    var maxNotionalAllowed = capital * maxLev;
    var cappedByLev = false;

    var finalQty = rawQty;
    if (rawNotional > maxNotionalAllowed) {
      finalQty = maxNotionalAllowed / entry;
      cappedByLev = true;
    }

    var notionalUsd = finalQty * entry;
    var effLev = notionalUsd / capital;
    var isolatedLev = clamp(Math.max(1, Math.ceil(effLev)), 1, Math.ceil(maxLev));
    var marginUsd = notionalUsd / isolatedLev;
    var maxLossUsd = finalQty * unitLossWithCosts;
    var stopDistPct = (stopDistAbs / entry) * 100;

    var dir = side === 'LONG' ? 1 : -1;
    var liq1NetMove = liq1 > 0 ? (((liq1 - entry) * dir) - feeSlipPerUnit) : 0;
    var targetNetMove = target > 0 ? (((target - entry) * dir) - feeSlipPerUnit) : 0;
    var rrLiq1 = liq1NetMove > 0 ? (liq1NetMove / unitLossWithCosts) : 0;
    var rrSurf = targetNetMove > 0 ? (targetNetMove / unitLossWithCosts) : 0;
    var beLockPrice = entry * (1 + dir * BE_LOCK_OFFSET_DEC);

    var guard = evaluateDeterministicGuard(sym, side);

    return {
      valid: true,
      symbol: sym,
      side: side,
      capital: Number(capital.toFixed(2)),
      riskPct: Number(riskPct.toFixed(2)),
      maxLev: maxLev,
      entry: entry,
      stop: stop,
      liq1: liq1,
      target: target,
      beLockPrice: beLockPrice,
      qty: finalQty,
      notionalUsd: Number(notionalUsd.toFixed(2)),
      marginUsd: Number(marginUsd.toFixed(2)),
      effLev: Number(effLev.toFixed(2)),
      isolatedLev: isolatedLev,
      stopDistPct: Number(stopDistPct.toFixed(2)),
      maxLossUsd: Number(maxLossUsd.toFixed(2)),
      rrLiq1: Number(rrLiq1.toFixed(2)),
      rrSurf: Number(rrSurf.toFixed(2)),
      cappedByLev: cappedByLev,
      guard: guard
    };
  }

  function formatBinanceOrderTicket(calc) {
    if (!calc || !calc.valid) return '';
    return [
      'ENCRYPTOS QUANT v5 — ORDEM DETERMINÍSTICA BINANCE USD-M',
      'Ativo: ' + calc.symbol + ' | Direção: ' + calc.side + ' (Isolada ' + calc.isolatedLev + 'x)',
      'Entrada: $' + fmtPx(calc.entry) + ' | Quantidade (Q): ' + Number(calc.qty.toPrecision(6)),
      'Nocional: $' + calc.notionalUsd.toFixed(2) + ' | Margem Est.: $' + calc.marginUsd.toFixed(2),
      'Stop Estrutural: $' + fmtPx(calc.stop) + ' (-' + calc.stopDistPct + '% | Risco Líq. c/ 0,15%: -$' + calc.maxLossUsd.toFixed(2) + ')',
      'Parcial 1 (25% + Trava 0x0 @ $' + fmtPx(calc.beLockPrice) + '): $' + fmtPx(calc.liq1) + ' (' + calc.rrLiq1 + 'R)',
      'Alvo Surf Piscina: $' + fmtPx(calc.target) + ' (' + calc.rrSurf + 'R pós-custos)'
    ].join('\n');
  }

  function executeLocalPaperPosition(calc, viaLabel) {
    if (!calc || !calc.valid) return { ok: false, reason: 'Cálculo inválido' };
    if (!calc.guard.allowed) {
      return { ok: false, reason: calc.guard.reasons[0] };
    }
    var exists = state.riskState.positions.some(function (p) { return p.symbol === calc.symbol; });
    if (exists) {
      return { ok: false, reason: 'Já existe uma posição Paper local aberta em ' + calc.symbol };
    }

    var pos = {
      id: 'LP_' + calc.symbol + '_' + Date.now(),
      symbol: calc.symbol,
      tf: getBridge() && getBridge().getState ? (getBridge().getState().tf || '15m') : '15m',
      side: calc.side,
      entry: calc.entry,
      lastPrice: calc.entry,
      stop: calc.stop,
      initialStop: calc.stop,
      liq1: calc.liq1,
      beLockPrice: calc.beLockPrice,
      target: calc.target,
      qtyTotal: calc.qty,
      qtyRem: calc.qty,
      notionalUsd: calc.notionalUsd,
      leverage: calc.isolatedLev,
      beLocked: false,
      partial1Done: false,
      realizedUsd: 0,
      maxWavePct: 0,
      via: viaLabel || 'Perp Desk v5.1',
      openedAt: Date.now()
    };

    state.riskState.positions.unshift(pos);
    state.riskState.risk.tradesInShift = num(state.riskState.risk.tradesInShift, 0) + 1;
    saveRiskAndPaperState();
    renderLocalPaperStrip();
    return { ok: true, position: pos };
  }

  function closeLocalPaperPosition(posId, exitPrice, reason) {
    var idx = state.riskState.positions.findIndex(function (p) { return p.id === posId; });
    if (idx === -1) return;
    var pos = state.riskState.positions[idx];
    var px = num(exitPrice, pos.lastPrice || pos.entry);
    var dir = pos.side === 'SHORT' ? -1 : 1;
    var remGross = (px - pos.entry) * dir * pos.qtyRem;
    var remFees = pos.qtyRem * pos.entry * ROUNDTRIP_COST_DEC;
    var totalNetUsd = Number((pos.realizedUsd + remGross - remFees).toFixed(2));

    state.riskState.positions.splice(idx, 1);

    var r = state.riskState.risk;
    r.currentEquity = Number(Math.max(10, num(r.currentEquity, 10000) + totalNetUsd).toFixed(2));
    r.dailyPnlUsd = Number((num(r.dailyPnlUsd, 0) + totalNetUsd).toFixed(2));
    r.dailyPnlPct = Number(((r.dailyPnlUsd / Math.max(10, num(r.baseCapital, 10000))) * 100).toFixed(2));
    if (totalNetUsd < -0.5) r.consecLosses = num(r.consecLosses, 0) + 1;
    else if (totalNetUsd > 0.5) r.consecLosses = 0;

    var netSpotPct = Number(((((px - pos.entry) * dir) / pos.entry) * 100 - ROUNDTRIP_COST_PCT).toFixed(2));
    var roePct = Number((netSpotPct * Math.max(1, num(pos.leverage, 1))).toFixed(1));

    var rec = {
      id: pos.id,
      symbol: pos.symbol,
      tf: pos.tf || '15m',
      side: pos.side,
      leverage: pos.leverage,
      entry: pos.entry,
      exit: px,
      netUsd: totalNetUsd,
      netPct: netSpotPct,
      roePct: roePct,
      maxWavePct: pos.maxWavePct,
      beLocked: pos.beLocked,
      reason: reason || 'Fechamento Manual',
      via: pos.via,
      openedAt: pos.openedAt,
      closedAt: Date.now()
    };

    state.riskState.journal.unshift(rec);
    if (state.riskState.journal.length > 250) state.riskState.journal.length = 250;
    saveRiskAndPaperState();
    renderLocalPaperStrip();

    try {
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('eq5:paperbot-closed', { detail: rec }));
      }
    } catch (_) {}

    notifyDesk('Paper Local encerrado: ' + rec.symbol + ' (' + (totalNetUsd >= 0 ? '+' : '') + '$' + totalNetUsd.toFixed(2) + ')', totalNetUsd >= 0 ? 'ok' : 'warn');
  }

  function stepLocalPaperPositionsOnPrices(pricesMap) {
    if (!state.riskState.positions.length || !pricesMap) return;
    var changed = false;
    var toClose = [];

    for (var i = 0; i < state.riskState.positions.length; i++) {
      var p = state.riskState.positions[i];
      var curPx = num(pricesMap[p.symbol], 0);
      if (!(curPx > 0)) continue;
      p.lastPrice = curPx;
      var dir = p.side === 'SHORT' ? -1 : 1;
      var wavePct = (((curPx - p.entry) * dir) / p.entry) * 100;
      if (wavePct > p.maxWavePct) p.maxWavePct = Number(wavePct.toFixed(2));

      if (dir === 1 ? curPx <= p.stop : curPx >= p.stop) {
        toClose.push({ id: p.id, px: p.stop, reason: p.beLocked ? 'Saída 0x0 Pós-Parcial' : 'Stop Estrutural' });
        continue;
      }

      if (!p.partial1Done && p.liq1 > 0 && (dir === 1 ? curPx >= p.liq1 : curPx <= p.liq1)) {
        var partQty = p.qtyTotal * 0.25;
        var partNet = ((p.liq1 - p.entry) * dir * partQty) - (partQty * p.entry * ROUNDTRIP_COST_DEC);
        p.realizedUsd = Number((p.realizedUsd + partNet).toFixed(2));
        p.qtyRem = p.qtyTotal - partQty;
        p.partial1Done = true;
        p.beLocked = true;
        p.stop = p.beLockPrice;
        changed = true;
        notifyDesk('Parcial 25% + Trava 0x0 acionada em ' + p.symbol, 'ok');
      }

      if (p.target > 0 && (dir === 1 ? curPx >= p.target : curPx <= p.target)) {
        toClose.push({ id: p.id, px: p.target, reason: 'Alvo Surf Piscina Atingido' });
      }
    }

    for (var k = 0; k < toClose.length; k++) {
      closeLocalPaperPosition(toClose[k].id, toClose[k].px, toClose[k].reason);
    }
    if (changed) saveRiskAndPaperState();
    renderLocalPaperStrip();
  }

  /* =========================================================================
   * 3. TELEMETRIA DE FITA AO VIVO: FUNDING RATE + @aggTrade (TPS/s & CVD $)
   * ========================================================================= */
  async function syncAllPerpFundingRates() {
    var now = Date.now();
    if (now - state.lastFundingSyncTs < 45000) return state.fundingMap;
    state.lastFundingSyncTs = now;
    try {
      var res = await fetch('https://fapi.binance.com/fapi/v1/premiumIndex');
      if (!res.ok) return state.fundingMap;
      var arr = await res.json();
      if (Array.isArray(arr)) {
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i];
          if (it && it.symbol) {
            var rate = parseFloat(it.lastFundingRate);
            if (Number.isFinite(rate)) state.fundingMap[it.symbol] = rate;
          }
        }
        if (root) root.__EQ_DESK_FUNDING__ = state.fundingMap;
        updateMicroTapeHudDom();
      }
    } catch (_) {}
    return state.fundingMap;
  }

  function connectFocusedAggTradeStream(rawSym) {
    var sym = normSym(rawSym);
    state.focusedSym = sym;
    if (state.aggSym === sym && state.aggWs && state.aggWs.readyState <= 1) return;

    if (state.aggWs) {
      try { state.aggWs.close(); } catch (_) {}
      state.aggWs = null;
    }
    state.aggSym = sym;
    state.aggTradesWindow = [];
    state.liveTps = 0;
    state.liveCvdUsd = 0;
    state.liveBuyUsd = 0;
    state.liveSellUsd = 0;
    updateMicroTapeHudDom();

    if (typeof WebSocket !== 'function' || (typeof document !== 'undefined' && document.hidden)) return;

    try {
      var ws = new WebSocket('wss://fstream.binance.com/ws/' + sym.toLowerCase() + '@aggTrade');
      state.aggWs = ws;
      ws.onmessage = function (ev) {
        try {
          var d = JSON.parse(ev.data);
          if (!d || d.e !== 'aggTrade') return;
          var px = parseFloat(d.p);
          var qty = parseFloat(d.q);
          var usd = px * qty;
          if (!Number.isFinite(usd) || usd <= 0) return;

          var now = Date.now();
          state.aggTradesWindow.push(now);
          var isTakerBuy = !Boolean(d.m);
          if (isTakerBuy) {
            state.liveBuyUsd += usd;
            state.liveCvdUsd += usd;
          } else {
            state.liveSellUsd += usd;
            state.liveCvdUsd -= usd;
          }

          if (state.riskState.positions.length) {
            var mp = {};
            mp[sym] = px;
            stepLocalPaperPositionsOnPrices(mp);
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  function flushLiveTapeMetrics() {
    var now = Date.now();
    var cutoff = now - 3000;
    while (state.aggTradesWindow.length && state.aggTradesWindow[0] < cutoff) {
      state.aggTradesWindow.shift();
    }
    state.liveTps = Number((state.aggTradesWindow.length / 3).toFixed(1));
    updateMicroTapeHudDom();
  }

  function updateMicroTapeHudDom() {
    if (typeof document === 'undefined') return;
    var hud = document.getElementById('eqSuiteTapeHud');
    if (!hud) return;

    var sym = getActiveFocusedSymbol();
    if (sym !== state.aggSym) {
      connectFocusedAggTradeStream(sym);
    }

    var fr = state.fundingMap[sym];
    var frTxt = Number.isFinite(fr) ? ((fr >= 0 ? '+' : '') + (fr * 100).toFixed(3) + '%') : '--';
    var frCls = !Number.isFinite(fr) ? 'c-s3' : (fr >= 0.00045 ? 'c-s5' : (fr < 0 ? 'c-s1' : 'c-s3'));
    var cvdCls = state.liveCvdUsd > 2500 ? 'c-s1' : (state.liveCvdUsd < -2500 ? 'c-s5' : 'c-s3');
    var tpsCls = state.liveTps >= 15 ? 'c-s1' : (state.liveTps >= 5 ? 'c-s2' : 'c-s3');

    hud.innerHTML =
      '<span>FR <strong class="' + frCls + '">' + frTxt + '</strong></span>' +
      '<span>TPS <strong class="' + tpsCls + '">' + state.liveTps.toFixed(1) + '/s</strong></span>' +
      '<span>CVD <strong class="' + cvdCls + '">' + fmtUsdSigned(state.liveCvdUsd) + '</strong></span>';
  }

  /* =========================================================================
   * 4. DOSSIÊ OPERACIONAL OBRIGATÓRIO DE 12 PONTOS (SEÇÃO 1.7)
   * ========================================================================= */
  function buildTwelvePointDossier(sym) {
    var target = normSym(sym || getActiveFocusedSymbol());
    var ev = getActiveEvaluation(target);
    var brState = (getBridge() && getBridge().getState) ? getBridge().getState() : {};
    var liq = (brState.liquidityMap && brState.liquidityMap[target]) || state.externalWallsBySym[target] || null;
    var fr = state.fundingMap[target];
    var frPctStr = Number.isFinite(fr) ? ((fr >= 0 ? '+' : '') + (fr * 100).toFixed(3) + '%') : 'N/D';
    var dlt = state.deltaMap[target] || null;
    var btcReset = Boolean(brState.btcRegime && brState.btcRegime.inAnyReset);

    var poolUp = liq && liq.shortLiqPoolAbove ? ('$' + fmtPx(liq.shortLiqPoolAbove.price)) : ('$' + fmtPx(ev.target));
    var poolDn = liq && liq.longLiqPoolBelow ? ('$' + fmtPx(liq.longLiqPoolBelow.price)) : ('$' + fmtPx(ev.stop));
    var spoofWarn = liq && liq.antiSpoofing && liq.antiSpoofing.spoofingWarning;

    return [
      {
        n: '01', title: 'Ativo & Regime Operacional',
        tag: '[DADO OBSERVADO]',
        body: ev.symbol + ' cotado a $' + fmtPx(ev.price) + ' | Sub-Bot atribuído: ' + ev.subBotId + (ev.immuneG5 ? ' (Escudo G5 Imune ativo)' : '') + ' | Convicção ' + ev.score + '/100 (' + ev.passedCount + '/5 Pilares).'
      },
      {
        n: '02', title: 'Contexto Macro & Filtro Mestre BTC',
        tag: '[INTERPRETAÇÃO]',
        body: (btcReset ? 'BTC em Reset Intraday (defesa ativa contra compras acopladas). ' : 'BTC em regime favorável sem flush impeditivo. ') +
              'Força relativa EXP_BTC 5m da moeda em ' + fmtSign(ev.eb5, 2) + '.'
      },
      {
        n: '03', title: 'Mapa de Liquidez & Order Book 6-Ex',
        tag: '[DADO OBSERVADO]',
        body: 'Piscina magnética superior: ' + poolUp + ' | Piscina inferior: ' + poolDn + '. ' +
              (spoofWarn ? 'ALERTA DE SPOOFING detectado em ordens grandes canceladas.' : 'Corredor de liquidez limpo (>= 1,25R antes de barreira firme).')
      },
      {
        n: '04', title: 'Posicionamento Derivativos (OI / LSR / Funding)',
        tag: '[DADO OBSERVADO]',
        body: 'OI Trend 5m: ' + fmtSign(ev.oi5, 2) + (dlt && dlt.dOi !== null ? (' (ΔOI ' + fmtSign(dlt.dOi, 2, '%') + ')') : '') +
              ' | LSR Varejo: ' + ev.lsr5.toFixed(2) + (dlt && dlt.dLsr !== null ? (' (ΔLSR ' + fmtSign(dlt.dLsr, 3) + ')') : '') +
              ' | Funding: ' + frPctStr + '.'
      },
      {
        n: '05', title: 'Atividade Algorítmica HFT & CVD Agressor',
        tag: '[DADO OBSERVADO]',
        body: 'Aceleração HFT: ' + ev.tpsR.toFixed(2) + 'x ritmo basal | Fita ao vivo: ' + state.liveTps.toFixed(1) + ' negócios/s com CVD líquido da sessão em ' + fmtUsdSigned(state.liveCvdUsd) + '.'
      },
      {
        n: '06', title: 'Hipótese Institucional Anti-Manada',
        tag: '[HIPÓTESE]',
        body: ev.side === 'LONG'
          ? 'Absorção institucional de vendas com varejo sub-alocado/vendido (LSR controlado) e entrada real de dinheiro novo (OI > 0) mirando liquidações de Shorts acima.'
          : 'Excesso de comprados atrasados (LSR elevado) combinado com saída de Open Interest / falha de topo (UTAD), favorecendo cascata de Long Flush.'
      },
      {
        n: '07', title: 'Cenário Long (Short Trap / Saída R3–R5)',
        tag: '[CONFIRMAÇÃO]',
        body: 'Exige fechamento de vela confirmando retomada da base com OI > +0,30, LSR <= 1,25, Funding < +0,045% e agressão compradora sustentando acima do nível.'
      },
      {
        n: '08', title: 'Cenário Short (Long Trap / Flush)',
        tag: '[CONFIRMAÇÃO]',
        body: 'Ativado quando LSR >= 1,80 com perda de suporte/LTA em vela fechada e OI cedendo, projetando varredura das piscinas 25x–50x de Longs abaixo.'
      },
      {
        n: '09', title: 'Gatilho Tático de Execução',
        tag: '[CONFIRMAÇÃO]',
        body: ev.trapLabel + ' em vela fechada | Entrada referência $' + fmtPx(ev.entry) + ' com Alavancagem Personalizada de ' + ev.leverage + 'x.'
      },
      {
        n: '10', title: 'Invalidação Estrutural & Anti-Violino',
        tag: '[DADO OBSERVADO]',
        body: 'Stop técnico calibrado pela volatilidade em $' + fmtPx(ev.stop) + ' (-' + ev.stopDistPct + '% Spot / ' + ev.expectedStopRoe + '% ROE isolado). Trava 0x0 (+0,18% coberto) em $' + fmtPx(ev.bePrice) + '.'
      },
      {
        n: '11', title: 'Risco/Retorno Líquido Pós-Custos (0,15%)',
        tag: '[DADO OBSERVADO]',
        body: 'Descontando 0,10% de taxas Taker ida/volta + 0,05% slippage: Alvo Surf em $' + fmtPx(ev.target) + ' entrega relação líquida de ' + ev.netRR + 'R.'
      },
      {
        n: '12', title: 'Conclusão & Incerteza Residual',
        tag: ev.approved ? '[CONFIRMAÇÃO]' : '[INCERTEZA]',
        body: (ev.approved ? 'SINAL APROVADO NOS 5 PILARES (' + ev.vetoReason + '). ' : 'AGUARDANDO CONFIRMAÇÃO COMPLETA (' + ev.vetoReason + '). ') +
              'Risco residual: reversão súbita do BTC ou cancelamento de parede no book antes do toque em Liq 1.'
      }
    ];
  }

  function renderDossierPane() {
    if (typeof document === 'undefined') return;
    var pane = document.getElementById('dossier12Pane');
    if (!pane || pane.style.display === 'none') return;

    var sym = getActiveFocusedSymbol();
    var pts = buildTwelvePointDossier(sym);

    var headActions =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding-bottom:4px;">' +
        '<strong class="mono" style="font-size:11px;color:#fff;">Dossiê 12 Pts • ' + esc(sym) + '</strong>' +
        '<button type="button" id="btnDossierOpenCalc" class="btn mono" style="height:22px;padding:0 8px;font-size:9.5px;border-color:rgba(0,255,136,0.45);color:#00ff88;">Dimensionar Ordem</button>' +
      '</div>';

    var cards = pts.map(function (pt) {
      var tagCls = pt.tag === '[CONFIRMAÇÃO]' ? 'c-s1' : (pt.tag === '[INCERTEZA]' ? 'c-s4' : (pt.tag === '[HIPÓTESE]' ? 'c-s2' : 'c-s3'));
      return '<div class="log-item mono" style="cursor:default;">' +
        '<div style="display:flex;justify-content:space-between;gap:6px;">' +
          '<strong style="color:#f4f4f5;">' + pt.n + '. ' + esc(pt.title) + '</strong>' +
          '<span class="' + tagCls + '" style="font-weight:700;font-size:9px;">' + esc(pt.tag) + '</span>' +
        '</div>' +
        '<div class="c-s3" style="line-height:1.38;">' + esc(pt.body) + '</div>' +
      '</div>';
    }).join('');

    pane.innerHTML = headActions + cards;
    var btnOpen = document.getElementById('btnDossierOpenCalc');
    if (btnOpen) {
      btnOpen.onclick = function () { openOrderCalculatorModal(null); };
    }
  }

  /* =========================================================================
   * 5. MEMÓRIA INDEXEDDB (5 SNAPSHOTS + ΔOI/ΔLSR) & INGESTÃO JSON / CSV
   * ========================================================================= */
  function openTerminalIdb() {
    return new Promise(function (resolve) {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) return resolve(null);
        var req = indexedDB.open(TERMINAL_DB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) {
            db.createObjectStore('snapshots', { keyPath: 'id' });
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function readIdbSnapshots() {
    var db = await openTerminalIdb();
    if (!db) return [];
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction('snapshots', 'readonly');
        var req = tx.objectStore('snapshots').getAll();
        req.onsuccess = function () {
          var list = Array.isArray(req.result) ? req.result : [];
          list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
          resolve(list);
        };
        req.onerror = function () { resolve([]); };
      } catch (_) {
        resolve([]);
      }
    });
  }

  async function saveSnapshotToIdb(rawJsonStr, sourceLabel, summaryMap) {
    var db = await openTerminalIdb();
    if (!db || !rawJsonStr) return;
    try {
      var existing = await readIdbSnapshots();
      var tx = db.transaction('snapshots', 'readwrite');
      var store = tx.objectStore('snapshots');
      var now = Date.now();
      store.put({
        id: 'snap_' + now,
        ts: now,
        source: sourceLabel || 'Manual JSON',
        coinCount: Object.keys(summaryMap || {}).length,
        summaryMap: summaryMap || {},
        rawJson: rawJsonStr
      });
      for (var i = MAX_IDB_SNAPSHOTS - 1; i < existing.length; i++) {
        if (existing[i] && existing[i].id) store.delete(existing[i].id);
      }
    } catch (_) {}
  }

  async function clearAllIdbSnapshots() {
    var db = await openTerminalIdb();
    if (!db) return;
    try {
      var tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').clear();
      notifyDesk('Memória IndexedDB limpa com sucesso', 'ok');
      renderCfgIngestionTabDom();
    } catch (_) {}
  }

  function parseAndIngestExternalCoins(rawInput, sourceLabel, persistIdb) {
    if (!rawInput) return { ok: false, count: 0 };
    var parsed = null;
    var rawStr = '';

    if (typeof rawInput === 'string') {
      rawStr = rawInput.trim();
      if (rawStr.length < 15) return { ok: false, count: 0 };
      try { parsed = JSON.parse(rawStr); } catch (_) { return { ok: false, count: 0 }; }
    } else if (typeof rawInput === 'object') {
      parsed = rawInput;
      try { rawStr = JSON.stringify(rawInput); } catch (_) {}
    }

    if (!parsed || typeof parsed !== 'object') return { ok: false, count: 0 };

    if (parsed.__timeline && Array.isArray(parsed.rows)) {
      var tSym = normSym(parsed.symbol || getActiveFocusedSymbol());
      state.timelineBySym[tSym] = parsed.rows;
      notifyDesk('Timeline 1m acoplada: ' + tSym + ' (' + parsed.rows.length + 'm)', 'ok');
      return { ok: true, count: parsed.rows.length };
    }

    var container = (parsed.coins && typeof parsed.coins === 'object' && !Array.isArray(parsed.coins))
      ? parsed.coins
      : ((parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) ? parsed.data : parsed);

    var cleanCoins = {};
    var nextSummary = {};

    Object.keys(container).forEach(function (k) {
      if (SKIP_KEYS.has(String(k).toLowerCase())) return;
      var v = container[k];
      if (!v || typeof v !== 'object' || Array.isArray(v)) return;
      var sym = normSym(k);
      var px = num(v.price != null ? v.price : v['price:1m'], 0);
      if (!(px > 0)) return;

      var oiNow = num(v['oi:5m'] != null ? v['oi:5m'] : v.oi, 0);
      var lsrNow = num(v['lsr:5m'] != null ? v['lsr:5m'] : v.lsr, 0);
      var prev = state.prevSummaryMap[sym];
      if (prev) {
        state.deltaMap[sym] = {
          dOi: (prev.oiCurr > 0 && oiNow > 0) ? (((oiNow - prev.oiCurr) / prev.oiCurr) * 100) : null,
          dLsr: (prev.lsrCurr > 0 && lsrNow > 0) ? (lsrNow - prev.lsrCurr) : null
        };
      }
      nextSummary[sym] = { oiCurr: oiNow, lsrCurr: lsrNow, price: px };
      cleanCoins[sym] = Object.assign({ price: px }, v);
    });

    var cnt = Object.keys(cleanCoins).length;
    if (!cnt) return { ok: false, count: 0 };

    state.prevSummaryMap = nextSummary;
    if (persistIdb && rawStr) {
      saveSnapshotToIdb(rawStr, sourceLabel || 'eAssets JSON', nextSummary);
    }

    var br = getBridge();
    if (br && typeof br.ingestExternalCoins === 'function') {
      br.ingestExternalCoins(cleanCoins, sourceLabel || 'eAssets Sync');
    }
    renderDossierPane();
    return { ok: true, count: cnt };
  }

  function exportUnifiedHistoryCsv() {
    var brState = (getBridge() && getBridge().getState) ? getBridge().getState() : {};
    var cloudHist = Array.isArray(brState.history) ? brState.history : [];
    var localHist = Array.isArray(state.riskState.journal) ? state.riskState.journal : [];

    var rows = [['Origem', 'DataHora', 'Ativo', 'Direcao', 'Alavancagem', 'Entrada', 'Saida', 'ROE_Pct', 'Net_USD', 'Trava_0x0', 'Motivo']];

    cloudHist.forEach(function (h) {
      var iso = h.closedAt ? new Date(h.closedAt).toISOString() : '';
      rows.push([
        'BOT_NUVEM_24H', iso, h.symbol || '', h.side || 'LONG', h.leverage || 10,
        h.entry || '', h.exit || '', num(h.roePct, 0).toFixed(2), num(h.pnlUsd, 0).toFixed(2),
        h.beLocked ? 'SIM' : 'NAO', String(h.reason || '').replace(/[,;\n]/g, ' ')
      ]);
    });

    localHist.forEach(function (j) {
      var iso = j.closedAt ? new Date(j.closedAt).toISOString() : '';
      rows.push([
        'PAPER_LOCAL', iso, j.symbol || '', j.side || 'LONG', j.leverage || 1,
        j.entry || '', j.exit || '', num(j.roePct, 0).toFixed(2), num(j.netUsd, 0).toFixed(2),
        j.beLocked ? 'SIM' : 'NAO', String(j.reason || '').replace(/[,;\n]/g, ' ')
      ]);
    });

    if (rows.length <= 1) {
      notifyDesk('Nenhum trade encerrado ainda para exportar CSV', 'warn');
      return;
    }

    var csvContent = '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    try {
      var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'encryptos_perp_desk_' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      notifyDesk('Diário exportado em .CSV (' + (rows.length - 1) + ' operações)', 'ok');
    } catch (_) {}
  }

  /* =========================================================================
   * 6. MODAL DETERMINÍSTICO DE ORDEM, PONTE 4D & COMPONENTES VISUAIS SUTIS
   * ========================================================================= */
  function injectSuiteStyles() {
    if (typeof document === 'undefined' || document.getElementById('eq-desk-suite-css')) return;
    var st = document.createElement('style');
    st.id = 'eq-desk-suite-css';
    st.textContent = [
      '.suite-tape-hud { display:inline-flex; align-items:center; gap:8px; font-size:10px; color:var(--txt-2); }',
      '.suite-radar-subbar { display:flex; align-items:center; justify-content:space-between; gap:6px; padding-top:2px; }',
      '.suite-sel-mini { height:24px; border-radius:6px; background:var(--bg-950); border:1px solid var(--line); color:var(--txt-2); font-size:10px; padding:0 6px; outline:none; max-width:168px; }',
      '.suite-pending-bar { margin:6px 8px 0 8px; padding:7px 11px; border-radius:10px; background:rgba(0,255,136,0.09); border:1px solid rgba(0,255,136,0.42); display:none; align-items:center; justify-content:space-between; gap:8px; font-size:11px; }',
      '.suite-pending-bar.is-shown { display:flex; }',
      '.suite-cfg-tabs { display:grid; grid-template-columns:1fr 1fr; gap:4px; padding:3px; margin:10px 14px 0 14px; border-radius:9px; background:var(--bg-950); border:1px solid var(--line); }',
      '.suite-cfg-tab { height:28px; border:0; border-radius:6px; background:transparent; color:var(--txt-2); font:600 11px "Inter",sans-serif; cursor:pointer; }',
      '.suite-cfg-tab.is-active { background:#ffffff; color:#050506; font-weight:700; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureOrderCalculatorModalDom() {
    if (typeof document === 'undefined') return null;
    var existing = document.getElementById('suiteOrderModalBackdrop');
    if (existing) return existing;

    var wrap = document.createElement('div');
    wrap.id = 'suiteOrderModalBackdrop';
    wrap.className = 'modal-backdrop';
    wrap.innerHTML =
      '<div class="cfg-card" style="max-width:520px;">' +
        '<div class="panel-hdr" style="height:44px;padding:0 14px;">' +
          '<span class="panel-title">Dimensionamento Determinístico &amp; Ponte 4D</span>' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<button id="btnCalcPullFocus" type="button" class="btn mono" style="height:26px;padding:0 9px;font-size:10px;">Ativo em Foco</button>' +
            '<button id="btnCloseOrderModal" type="button" class="btn btn-icon" style="height:28px;width:28px;">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="cfg-body scroll-y">' +
          '<div id="suiteGuardStatusBox" class="plan-kv mono" style="display:flex;align-items:center;justify-content:space-between;gap:8px;"></div>' +
          '<div class="cfg-grid">' +
            '<div class="cfg-field"><label>Ativo Perpétuo</label><input id="soSym" type="text" class="cfg-inp" style="text-transform:uppercase;" /></div>' +
            '<div class="cfg-field"><label>Direção</label><select id="soSide" class="cfg-inp"><option value="LONG">LONG (Short Trap)</option><option value="SHORT">SHORT (Long Trap)</option></select></div>' +
            '<div class="cfg-field"><label>Capital Base ($)</label><input id="soCap" type="number" step="50" class="cfg-inp" /></div>' +
            '<div class="cfg-field"><label>Risco Trade (%) / Teto Alav (x)</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;"><input id="soRisk" type="number" step="0.1" min="0.1" max="5" class="cfg-inp" /><input id="soMaxLev" type="number" step="1" min="1" max="25" class="cfg-inp" /></div></div>' +
            '<div class="cfg-field"><label>Entrada ($)</label><input id="soEntry" type="number" step="any" class="cfg-inp" /></div>' +
            '<div class="cfg-field"><label>Stop Estrutural ($)</label><input id="soStop" type="number" step="any" class="cfg-inp" /></div>' +
            '<div class="cfg-field"><label>Parcial 1 • 25% + 0x0 ($)</label><input id="soLiq1" type="number" step="any" class="cfg-inp" /></div>' +
            '<div class="cfg-field"><label>Alvo Surf Piscina ($)</label><input id="soTarget" type="number" step="any" class="cfg-inp" /></div>' +
          '</div>' +
          '<div id="soAuditSummary" class="plan-kv mono" style="padding:10px;line-height:1.55;"></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
            '<button id="btnSoCopyBinance" type="button" class="btn" style="height:38px;font-size:11.5px;">Copiar Ordem p/ Binance</button>' +
            '<button id="btnSoExecPaper" type="button" class="btn btn-sim-active" style="height:38px;font-size:11.5px;">Executar Paper Local</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    wrap.onclick = function (e) {
      if (e.target === wrap) wrap.classList.remove('is-open');
    };
    document.body.appendChild(wrap);

    document.getElementById('btnCloseOrderModal').onclick = function () {
      wrap.classList.remove('is-open');
    };
    document.getElementById('btnCalcPullFocus').onclick = function () {
      fillOrderModalFromFocusedAsset();
    };
    ['soSym', 'soSide', 'soCap', 'soRisk', 'soMaxLev', 'soEntry', 'soStop', 'soLiq1', 'soTarget'].forEach(function (id) {
      var inp = document.getElementById(id);
      if (inp) inp.oninput = refreshOrderModalCalculation;
    });

    document.getElementById('btnSoCopyBinance').onclick = async function () {
      var c = readCurrentModalCalc();
      if (!c.valid) { notifyDesk(c.error, 'bad'); return; }
      var ok = await copyTextSafe(formatBinanceOrderTicket(c));
      notifyDesk(ok ? ('Ticket ' + c.symbol + ' copiado p/ Binance') : 'Não foi possível copiar automaticamente', ok ? 'ok' : 'warn');
    };

    document.getElementById('btnSoExecPaper').onclick = function () {
      var c = readCurrentModalCalc();
      if (!c.valid) { notifyDesk(c.error, 'bad'); return; }
      var res = executeLocalPaperPosition(c, 'Calculadora Determinística Desk');
      if (!res.ok) {
        notifyDesk(res.reason, 'bad');
        return;
      }
      safeLsRemove(PENDING_ORDER_KEY);
      checkPending4dOrderBanner();
      wrap.classList.remove('is-open');
      notifyDesk('Posição Paper aberta em ' + c.symbol + ' (' + c.isolatedLev + 'x)', 'ok');
    };

    return wrap;
  }

  function readCurrentModalCalc() {
    var cap = num(document.getElementById('soCap').value, 10000);
    var rPct = num(document.getElementById('soRisk').value, 0.5);
    var mLev = num(document.getElementById('soMaxLev').value, 10);
    state.riskState.risk.riskPerTradePct = rPct;
    state.riskState.risk.maxLevCap = mLev;
    if (cap >= 50) state.riskState.risk.currentEquity = cap;
    saveRiskAndPaperState();

    return computeDeterministicOrderMath({
      symbol: document.getElementById('soSym').value,
      side: document.getElementById('soSide').value,
      capital: cap,
      riskPct: rPct,
      maxLev: mLev,
      entry: document.getElementById('soEntry').value,
      stop: document.getElementById('soStop').value,
      liq1: document.getElementById('soLiq1').value,
      target: document.getElementById('soTarget').value
    });
  }

  function refreshOrderModalCalculation() {
    var c = readCurrentModalCalc();
    var gBox = document.getElementById('suiteGuardStatusBox');
    var aBox = document.getElementById('soAuditSummary');
    var r = state.riskState.risk;

    if (gBox) {
      var guard = c.valid ? c.guard : evaluateDeterministicGuard(document.getElementById('soSym').value, document.getElementById('soSide').value);
      gBox.innerHTML =
        '<div><span style="margin:0;">Patrimônio <strong>$' + num(r.currentEquity, 10000).toLocaleString('en-US') + '</strong> · Turno ' + fmtSign(r.dailyPnlPct, 2, '%') + ' · Trades ' + r.tradesInShift + '/' + r.maxTradesPerShift + '</span></div>' +
        '<strong class="rc-tag ' + (guard.allowed ? 'b-s1' : 'b-s5') + '">' + (guard.allowed ? 'GUARDIÃO LIBERADO' : 'DISJUNTOR ATIVO') + '</strong>';
    }

    if (!aBox) return;
    if (!c.valid) {
      aBox.innerHTML = '<span class="c-s5">' + esc(c.error) + '</span>';
      return;
    }

    aBox.innerHTML =
      '<div style="display:flex;justify-content:space-between;"><span>Quantidade Exata (Q):</span><strong style="color:#fff;">' + Number(c.qty.toPrecision(6)) + ' ' + esc(c.symbol.replace(/USDT$/, '')) + '</strong></div>' +
      '<div style="display:flex;justify-content:space-between;"><span>Nocional / Margem (' + c.isolatedLev + 'x):</span><strong>$' + c.notionalUsd.toFixed(2) + ' / $' + c.marginUsd.toFixed(2) + '</strong></div>' +
      '<div style="display:flex;justify-content:space-between;"><span>Perda Máx. c/ 0,15% Custos:</span><strong class="c-s5">-$' + c.maxLossUsd.toFixed(2) + ' (-' + c.stopDistPct + '%)</strong></div>' +
      '<div style="display:flex;justify-content:space-between;"><span>R:R Líquido (Liq1 / Surf):</span><strong class="c-s1">' + c.rrLiq1 + 'R / ' + c.rrSurf + 'R</strong></div>' +
      (c.cappedByLev ? '<div class="c-s4" style="font-size:9.5px;margin-top:3px;">Nota: Lote limitado pelo teto de alavancagem (' + c.maxLev + 'x).</div>' : '') +
      (!c.guard.allowed ? '<div class="c-s5" style="font-size:9.5px;margin-top:3px;">Veto: ' + esc(c.guard.reasons[0]) + '</div>' : '');
  }

  function fillOrderModalFromFocusedAsset() {
    var ev = getActiveEvaluation(getActiveFocusedSymbol());
    document.getElementById('soSym').value = ev.symbol;
    document.getElementById('soSide').value = ev.side;
    document.getElementById('soCap').value = state.riskState.risk.currentEquity || 10000;
    document.getElementById('soRisk').value = state.riskState.risk.riskPerTradePct || 0.5;
    document.getElementById('soMaxLev').value = ev.leverage || state.riskState.risk.maxLevCap || 10;
    document.getElementById('soEntry').value = Number(ev.entry.toPrecision(7));
    document.getElementById('soStop').value = Number(ev.stop.toPrecision(7));
    document.getElementById('soLiq1').value = Number(ev.bePrice.toPrecision(7));
    document.getElementById('soTarget').value = Number(ev.target.toPrecision(7));
    refreshOrderModalCalculation();
  }

  function openOrderCalculatorModal(customOrder) {
    var modal = ensureOrderCalculatorModalDom();
    if (!modal) return;
    if (customOrder && customOrder.symbol) {
      document.getElementById('soSym').value = normSym(customOrder.symbol);
      document.getElementById('soSide').value = String(customOrder.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
      document.getElementById('soCap').value = state.riskState.risk.currentEquity || 10000;
      document.getElementById('soRisk').value = state.riskState.risk.riskPerTradePct || 0.5;
      document.getElementById('soMaxLev').value = num(customOrder.leverage, 10);
      document.getElementById('soEntry').value = num(customOrder.entry, 0);
      document.getElementById('soStop').value = num(customOrder.stop, 0);
      document.getElementById('soLiq1').value = num(customOrder.liq1 || customOrder.beTriggerPrice, 0);
      document.getElementById('soTarget').value = num(customOrder.target || customOrder.liq2, 0);
      refreshOrderModalCalculation();
    } else {
      fillOrderModalFromFocusedAsset();
    }
    modal.classList.add('is-open');
  }

  function checkPending4dOrderBanner() {
    if (typeof document === 'undefined') return;
    var bar = document.getElementById('suitePendingOrderBar');
    if (!bar) return;
    var ord = safeLsGet(PENDING_ORDER_KEY, null);
    if (!ord || !ord.symbol || !(num(ord.entry, 0) > 0) || ord.ts === state.pendingDismissedTs) {
      bar.classList.remove('is-shown');
      return;
    }
    bar.classList.add('is-shown');
    var lbl = document.getElementById('suitePendingTxt');
    if (lbl) {
      lbl.textContent = 'Ponte 4D recebida: ' + normSym(ord.symbol) + ' ' + (ord.side || 'LONG') + ' @ $' + fmtPx(ord.entry) + ' (Stop $' + fmtPx(ord.stop) + ')';
    }
  }

  function renderLocalPaperStrip() {
    if (typeof document === 'undefined') return;
    var host = document.getElementById('suiteLocalPaperHost');
    if (!host) return;
    var list = state.riskState.positions;
    if (!list.length) {
      host.innerHTML = '';
      return;
    }
    host.innerHTML = list.map(function (p) {
      var dir = p.side === 'SHORT' ? -1 : 1;
      var netSpot = (((num(p.lastPrice, p.entry) - p.entry) * dir) / p.entry) * 100 - ROUNDTRIP_COST_PCT;
      var roe = netSpot * Math.max(1, num(p.leverage, 1));
      return '<div class="pos-card mono" style="margin:0 8px 6px 8px;border-color:rgba(56,189,248,0.35);">' +
        '<div class="rc-row">' +
          '<strong style="color:#fff;font-size:11.5px;">' + esc(p.symbol) + ' <span class="rc-tag b-s3">PAPER LOCAL ' + p.leverage + 'x</span></strong>' +
          '<strong class="' + (roe >= 0 ? 'c-s1' : 'c-s5') + '">' + fmtSign(roe, 1, '%') + '</strong>' +
        '</div>' +
        '<div class="rc-row c-s3" style="font-size:9.8px;">' +
          '<span>Ent $' + fmtPx(p.entry) + ' ➔ $' + fmtPx(p.lastPrice) + (p.beLocked ? ' · 0x0 Ativo' : '') + '</span>' +
          '<button type="button" data-close-lp="' + esc(p.id) + '" class="btn" style="height:20px;padding:0 7px;font-size:9.5px;color:var(--sem-5);">Encerrar</button>' +
        '</div>' +
      '</div>';
    }).join('');

    host.querySelectorAll('[data-close-lp]').forEach(function (b) {
      b.onclick = function () {
        closeLocalPaperPosition(b.getAttribute('data-close-lp'), null, 'Encerramento Manual Desk');
      };
    });
  }

  /* =========================================================================
   * 7. ABA DE INGESTÃO JSON / ARQUIVO / INDEXEDDB DENTRO DO MODAL #btnCfg
   * ========================================================================= */
  async function renderCfgIngestionTabDom() {
    if (typeof document === 'undefined') return;
    var pane = document.getElementById('suiteCfgDataPane');
    if (!pane) return;

    var snaps = await readIdbSnapshots();
    var master = safeLsGet(MASTER_STRAT_KEY, null);
    var r = state.riskState.risk;

    var snapsHtml = snaps.length
      ? snaps.map(function (sn) {
          var hr = new Date(sn.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          return '<div class="bk-row mono" style="height:28px;">' +
            '<span>' + esc(sn.source || 'Snapshot') + ' (' + (sn.coinCount || 0) + 'm · ' + hr + ')</span>' +
            '<button type="button" data-restore-snap="' + esc(sn.id) + '" class="btn" style="height:21px;padding:0 7px;font-size:9.5px;">Restaurar</button>' +
          '</div>';
        }).join('')
      : '<div class="mono c-s3" style="font-size:10px;padding:6px 0;">Nenhum snapshot manual salvo no IndexedDB.</div>';

    pane.innerHTML =
      (master && master.name
        ? ('<div class="plan-kv mono" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
             '<div><span>Estratégia Mestre Fixada</span><strong class="c-s1">' + esc(master.name) + '</strong></div>' +
             '<button type="button" id="btnUnpinMasterStrat" class="btn" style="height:24px;padding:0 8px;font-size:10px;color:var(--sem-5);">Desafixar</button>' +
           '</div>')
        : '') +
      '<div>' +
        '<label style="display:block;font-size:10.5px;font-weight:600;color:var(--txt-2);margin-bottom:4px;">Colar JSON do eAssets ou Timeline 1m (Safari iOS Safe)</label>' +
        '<textarea id="suiteManualJsonTa" rows="3" placeholder="Cole aqui o JSON exportado do eAssets..." style="width:100%;border-radius:9px;background:var(--bg-950);border:1px solid var(--line);color:#fff;padding:8px;font:16px \'JetBrains Mono\',monospace;outline:none;"></textarea>' +
        '<div style="display:flex;gap:6px;margin-top:6px;">' +
          '<button type="button" id="btnSuiteApplyJson" class="btn btn-sim-active" style="flex:1;height:32px;font-size:11px;">Processar JSON</button>' +
          '<label for="suiteJsonFileInp" class="btn" style="height:32px;padding:0 11px;font-size:11px;cursor:pointer;">Abrir Arquivo (.json/.gz)</label>' +
          '<input id="suiteJsonFileInp" type="file" accept=".json,.txt,.gz,.zip" style="display:none;" />' +
        '</div>' +
      '</div>' +
      '<div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">' +
          '<label style="font-size:10.5px;font-weight:600;color:var(--txt-2);">Memória IndexedDB (Últimos 5 Snapshots &amp; ΔOI/ΔLSR)</label>' +
          '<button type="button" id="btnSuiteClearIdb" class="btn" style="height:21px;padding:0 7px;font-size:9.5px;color:var(--sem-5);">Limpar</button>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:4px;">' + snapsHtml + '</div>' +
      '</div>' +
      '<div class="plan-kv mono" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        '<div><span>Guardião Local: PnL ' + fmtSign(r.dailyPnlPct, 2, '%') + ' · Trades ' + r.tradesInShift + '/' + r.maxTradesPerShift + ' · Stops ' + r.consecLosses + '/' + r.maxConsecLosses + '</span></div>' +
        '<button type="button" id="btnSuiteResetShift" class="btn" style="height:25px;padding:0 9px;font-size:10px;">Novo Turno</button>' +
      '</div>';

    var btnUnpin = document.getElementById('btnUnpinMasterStrat');
    if (btnUnpin) {
      btnUnpin.onclick = function () {
        safeLsRemove(MASTER_STRAT_KEY);
        notifyDesk('Estratégia Mestre desafixada', 'ok');
        renderCfgIngestionTabDom();
      };
    }

    document.getElementById('btnSuiteApplyJson').onclick = function () {
      var txt = document.getElementById('suiteManualJsonTa').value;
      var rIng = parseAndIngestExternalCoins(txt, 'Colagem Manual Desk', true);
      if (rIng.ok) {
        document.getElementById('suiteManualJsonTa').value = '';
        notifyDesk('JSON ingerido com sucesso (' + rIng.count + ' registros)', 'ok');
        renderCfgIngestionTabDom();
      } else {
        notifyDesk('JSON inválido ou vazio', 'bad');
      }
    };

    document.getElementById('suiteJsonFileInp').onchange = async function (ev) {
      var file = ev.target && ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        var txt = '';
        var low = file.name.toLowerCase();
        if (low.endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
          txt = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
        } else {
          txt = await file.text();
        }
        var rIng = parseAndIngestExternalCoins(txt, file.name, true);
        notifyDesk(rIng.ok ? ('Arquivo carregado: ' + rIng.count + ' moedas') : 'Falha ao interpretar arquivo', rIng.ok ? 'ok' : 'bad');
        if (rIng.ok) renderCfgIngestionTabDom();
      } catch (_) {
        notifyDesk('Erro ao ler arquivo', 'bad');
      }
      ev.target.value = '';
    };

    document.getElementById('btnSuiteClearIdb').onclick = clearAllIdbSnapshots;

    document.getElementById('btnSuiteResetShift').onclick = function () {
      state.riskState.risk.dailyPnlUsd = 0;
      state.riskState.risk.dailyPnlPct = 0;
      state.riskState.risk.tradesInShift = 0;
      state.riskState.risk.consecLosses = 0;
      state.riskState.risk.shiftStartedAt = Date.now();
      saveRiskAndPaperState();
      notifyDesk('Contadores e disjuntores do turno resetados', 'ok');
      renderCfgIngestionTabDom();
    };

    pane.querySelectorAll('[data-restore-snap]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-restore-snap');
        var found = snaps.find(function (s) { return s.id === id; });
        if (found && found.rawJson) {
          var res = parseAndIngestExternalCoins(found.rawJson, 'Cache IndexedDB', false);
          if (res.ok) notifyDesk('Snapshot restaurado (' + res.count + ' moedas)', 'ok');
        }
      };
    });
  }

  /* =========================================================================
   * 8. MONTAGEM NÃO-DESTRUTIVA NOS ELEMENTOS DA PERP DESK & ORDENAÇÃO 500+
   * ========================================================================= */
  function sortAndPaginateRadarItems(list) {
    if (!Array.isArray(list)) return [];
    var mode = state.sortMode;
    var sorted = list.slice().sort(function (a, b) {
      if (mode === 'tps_jump') return (num(b.tpsR, 0) - num(a.tpsR, 0)) || (b.score - a.score);
      if (mode === 'oi_flow') return (num(b.oi5, 0) - num(a.oi5, 0)) || (b.score - a.score);
      if (mode === 'exp_btc') return (num(b.eb5, 0) - num(a.eb5, 0)) || (b.score - a.score);
      if (mode === 'lsr_squeeze') return (num(a.lsr5, 9) - num(b.lsr5, 9)) || (b.score - a.score);
      if (mode === 'short_flush') {
        var sa = (a.side === 'SHORT' ? 40 : 0) + num(a.lsr5, 1) * 12 - num(a.oi5, 0);
        var sb = (b.side === 'SHORT' ? 40 : 0) + num(b.lsr5, 1) * 12 - num(b.oi5, 0);
        return sb - sa;
      }
      if (a.approved !== b.approved) return a.approved ? -1 : 1;
      return (b.score - a.score) || (num(b.tpsR, 0) - num(a.tpsR, 0));
    });
    return sorted.slice(0, state.radarLimit);
  }

  function mountDomEnhancements() {
    if (typeof document === 'undefined') return;
    injectSuiteStyles();

    /* 1. Barra de Ordem 4D Pendente logo abaixo do cabeçalho */
    var rootEl = document.querySelector('.desk-root');
    var mainGrid = document.querySelector('.bento-grid');
    if (rootEl && mainGrid && !document.getElementById('suitePendingOrderBar')) {
      var pBar = document.createElement('div');
      pBar.id = 'suitePendingOrderBar';
      pBar.className = 'suite-pending-bar mono';
      pBar.innerHTML =
        '<span id="suitePendingTxt" class="c-s1" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Ordem 4D pendente</span>' +
        '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
          '<button type="button" id="btnPendingReview" class="btn btn-sim-active" style="height:24px;padding:0 9px;font-size:10px;">Revisar &amp; Executar</button>' +
          '<button type="button" id="btnPendingDismiss" class="btn" style="height:24px;padding:0 7px;font-size:10px;">✕</button>' +
        '</div>';
      rootEl.insertBefore(pBar, mainGrid);

      document.getElementById('btnPendingReview').onclick = function () {
        var ord = safeLsGet(PENDING_ORDER_KEY, null);
        if (ord) openOrderCalculatorModal(ord);
      };
      document.getElementById('btnPendingDismiss').onclick = function () {
        var ord = safeLsGet(PENDING_ORDER_KEY, null);
        if (ord) state.pendingDismissedTs = ord.ts;
        safeLsRemove(PENDING_ORDER_KEY);
        checkPending4dOrderBanner();
      };
    }

    /* 2. Micro-HUD de Fita (Funding + TPS/s + CVD) no HUD do Gráfico Central */
    var chartHud = document.querySelector('.chart-hud-overlay');
    if (chartHud && !document.getElementById('eqSuiteTapeHud')) {
      var sep = document.createElement('span');
      sep.className = 'c-s3';
      sep.textContent = '·';
      var tape = document.createElement('span');
      tape.id = 'eqSuiteTapeHud';
      tape.className = 'suite-tape-hud mono';
      chartHud.appendChild(sep);
      chartHud.appendChild(tape);
    }

    /* 3. Botão "Ordem / Lote" ao lado do veredito no Reator Neural */
    var vTag = document.getElementById('verdictSubBotTag');
    if (vTag && vTag.parentElement && !document.getElementById('btnOpenSuiteOrder')) {
      var rightWrap = document.createElement('div');
      rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;flex-shrink:0;';
      vTag.parentElement.insertBefore(rightWrap, vTag);
      rightWrap.appendChild(vTag);

      var btnOrd = document.createElement('button');
      btnOrd.id = 'btnOpenSuiteOrder';
      btnOrd.type = 'button';
      btnOrd.className = 'btn mono';
      btnOrd.style.cssText = 'height:22px;padding:0 8px;font-size:9.8px;border-color:rgba(255,255,255,0.18);';
      btnOrd.textContent = 'Ordem / Lote';
      btnOrd.onclick = function () { openOrderCalculatorModal(null); };
      rightWrap.appendChild(btnOrd);
    }

    /* 4. 3ª Aba "Dossiê 12p" no painel inferior da Coluna Direita (#intelTabGroup) */
    var tabGrp = document.getElementById('intelTabGroup');
    var boxBB = document.getElementById('boxBlackBox');
    if (tabGrp && boxBB && !document.getElementById('dossier12Pane')) {
      var dBtn = document.createElement('button');
      dBtn.type = 'button';
      dBtn.className = 'tf-btn';
      dBtn.setAttribute('data-itab', 'dossier');
      dBtn.textContent = 'Dossiê 12p';
      tabGrp.appendChild(dBtn);

      var dPane = document.createElement('div');
      dPane.id = 'dossier12Pane';
      dPane.className = 'pos-list scroll-y';
      dPane.style.display = 'none';
      boxBB.appendChild(dPane);

      tabGrp.querySelectorAll('[data-itab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-itab');
          tabGrp.querySelectorAll('[data-itab]').forEach(function (x) {
            x.classList.toggle('is-active', x === btn);
          });
          var bbPane = document.getElementById('blackBoxPane');
          var bkPane = document.getElementById('bookLiqPane');
          var fltSel = document.getElementById('logFilterSel');
          if (bbPane) bbPane.style.display = mode === 'blackbox' ? 'flex' : 'none';
          if (bkPane) bkPane.style.display = mode === 'book' ? 'flex' : 'none';
          dPane.style.display = mode === 'dossier' ? 'flex' : 'none';
          if (fltSel) fltSel.style.display = mode === 'blackbox' ? 'inline-block' : 'none';
          if (mode === 'dossier') renderDossierPane();
        });
      });
    }

    /* 5. Seletor de Ordenação + Paginação 500+ na Coluna 1 (#paneRadar) */
    var rControls = document.querySelector('.radar-controls');
    if (rControls && !document.getElementById('suiteRadarSortSel')) {
      var sub = document.createElement('div');
      sub.className = 'suite-radar-subbar mono';
      sub.innerHTML =
        '<select id="suiteRadarSortSel" class="suite-sel-mini mono" title="Ordenar Radar">' +
          '<option value="bot_score">Ord: Convicção Bot</option>' +
          '<option value="tps_jump">Ord: Salto HFT (TPS)</option>' +
          '<option value="oi_flow">Ord: Fluxo OI 5m</option>' +
          '<option value="exp_btc">Ord: Força vs BTC</option>' +
          '<option value="lsr_squeeze">Ord: Squeeze (Menor LSR)</option>' +
          '<option value="short_flush">Ord: Long Trap / Short</option>' +
        '</select>' +
        '<button type="button" id="btnSuiteMoreCoins" class="btn mono" style="height:24px;padding:0 8px;font-size:9.8px;">Ver 500+</button>';
      rControls.appendChild(sub);

      document.getElementById('suiteRadarSortSel').onchange = function (e) {
        state.sortMode = e.target.value || 'bot_score';
        var br = getBridge();
        if (br && typeof br.renderRadarList === 'function') br.renderRadarList();
      };
      document.getElementById('btnSuiteMoreCoins').onclick = function () {
        state.radarLimit = state.radarLimit >= 500 ? 60 : 550;
        this.textContent = state.radarLimit >= 500 ? 'Top 60' : 'Ver 500+';
        this.classList.toggle('btn-bot-on', state.radarLimit >= 500);
        var br = getBridge();
        if (br && typeof br.renderRadarList === 'function') br.renderRadarList();
      };
    }

    /* 6. Host de Posições Paper Locais + Botão CSV na Curva Equity 24H */
    var boxPos = document.getElementById('boxPositions');
    var posList = document.getElementById('positionsList');
    if (boxPos && posList && !document.getElementById('suiteLocalPaperHost')) {
      var lpHost = document.createElement('div');
      lpHost.id = 'suiteLocalPaperHost';
      boxPos.insertBefore(lpHost, posList);
    }

    var eqHdr = document.querySelector('#boxEquity .panel-hdr');
    if (eqHdr && !document.getElementById('btnSuiteExportCsv')) {
      var rightEq = document.createElement('div');
      rightEq.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
      var roeEl = document.getElementById('eqTotalRoeLbl');
      if (roeEl) rightEq.appendChild(roeEl);
      var btnCsv = document.createElement('button');
      btnCsv.id = 'btnSuiteExportCsv';
      btnCsv.type = 'button';
      btnCsv.className = 'btn mono';
      btnCsv.style.cssText = 'height:20px;padding:0 6px;font-size:9px;';
      btnCsv.title = 'Exportar histórico de operações em .CSV';
      btnCsv.textContent = 'CSV ↓';
      btnCsv.onclick = exportUnifiedHistoryCsv;
      rightEq.appendChild(btnCsv);
      eqHdr.appendChild(rightEq);
    }

    /* 7. Abas [Bot Nuvem 24/7] e [Dados, JSON & Risco] dentro do Modal #btnCfg */
    var cfgCard = document.querySelector('#cfgModalBackdrop .cfg-card');
    var cfgBody = cfgCard ? cfgCard.querySelector('.cfg-body') : null;
    if (cfgCard && cfgBody && !document.getElementById('suiteCfgTabsBar')) {
      var tabsBar = document.createElement('div');
      tabsBar.id = 'suiteCfgTabsBar';
      tabsBar.className = 'suite-cfg-tabs';
      tabsBar.innerHTML =
        '<button type="button" data-scfg="bot" class="suite-cfg-tab is-active">Parâmetros Bot 24/7</button>' +
        '<button type="button" data-scfg="data" class="suite-cfg-tab">Dados, JSON &amp; Risco</button>';
      cfgCard.insertBefore(tabsBar, cfgBody);

      var dataPane = document.createElement('div');
      dataPane.id = 'suiteCfgDataPane';
      dataPane.className = 'cfg-body scroll-y';
      dataPane.style.display = 'none';
      cfgCard.appendChild(dataPane);

      tabsBar.querySelectorAll('[data-scfg]').forEach(function (b) {
        b.onclick = function () {
          var tab = b.getAttribute('data-scfg');
          state.cfgTab = tab;
          tabsBar.querySelectorAll('[data-scfg]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
          cfgBody.style.display = tab === 'bot' ? 'flex' : 'none';
          dataPane.style.display = tab === 'data' ? 'flex' : 'none';
          if (tab === 'data') renderCfgIngestionTabDom();
        };
      });
    }
  }

  /* =========================================================================
   * 9. BOOT, HOOKS GLOBAIS (USERSCRIPTS / CLOUD-SYNC) & API PÚBLICA
   * ========================================================================= */
  function boot() {
    if (state.booted) return;
    state.booted = true;

    /* Hook oficial para cloud-sync.js e 1_Encryptos_Eassets_AutoBridge.user.js */
    if (root && typeof root.onEAssetsSync !== 'function') {
      root.onEAssetsSync = function (rawJsonStr, sourceLabel) {
        return parseAndIngestExternalCoins(rawJsonStr, sourceLabel || 'Cloud/Userscript', false);
      };
    }

    if (typeof document !== 'undefined') {
      mountDomEnhancements();
      checkPending4dOrderBanner();
      renderLocalPaperStrip();
      syncAllPerpFundingRates();
      connectFocusedAggTradeStream(getActiveFocusedSymbol());

      state.hudFlushTimer = setInterval(function () {
        if (document.hidden) return;
        flushLiveTapeMetrics();
      }, 450);

      state.fundingTimer = setInterval(function () {
        if (document.hidden) return;
        syncAllPerpFundingRates();
      }, 60000);

      /* Observa troca de moeda em foco na Desk para atualizar @aggTrade e Dossiê 12 Pts */
      var focusSymEl = document.getElementById('focusSymLbl');
      if (focusSymEl && typeof MutationObserver !== 'undefined') {
        new MutationObserver(function () {
          var nextSym = getActiveFocusedSymbol();
          if (nextSym !== state.aggSym) connectFocusedAggTradeStream(nextSym);
          renderDossierPane();
        }).observe(focusSymEl, { childList: true, characterData: true, subtree: true });
      }
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', function (ev) {
        if (ev.key === PENDING_ORDER_KEY) checkPending4dOrderBanner();
        if (ev.key === RISK_STORE_KEY) {
          state.riskState = loadRiskAndPaperState();
          renderLocalPaperStrip();
        }
      });

      window.addEventListener('focus', checkPending4dOrderBanner);

      window.addEventListener('eq94:eassets-data', function (ev) {
        if (ev && ev.detail && ev.detail.data) {
          parseAndIngestExternalCoins({ coins: ev.detail.data }, 'eq94:eassets-data', false);
        }
      });

      window.addEventListener('eq94:timeline-data', function (ev) {
        var d = ev && ev.detail;
        if (d && d.symbol && Array.isArray(d.rows)) {
          state.timelineBySym[normSym(d.symbol)] = d.rows;
        }
      });

      window.addEventListener('eq93:liquidity-pack', function (ev) {
        var d = ev && ev.detail;
        if (d && d.symbol) {
          state.externalWallsBySym[normSym(d.symbol)] = d;
          renderDossierPane();
        }
      });

      window.addEventListener('eq:live-tickers-0ms', function (ev) {
        if (ev && ev.detail && ev.detail.prices) {
          stepLocalPaperPositionsOnPrices(ev.detail.prices);
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    boot: boot,
    openOrderCalculatorModal: openOrderCalculatorModal,
    computeDeterministicOrderMath: computeDeterministicOrderMath,
    evaluateDeterministicGuard: evaluateDeterministicGuard,
    buildTwelvePointDossier: buildTwelvePointDossier,
    parseAndIngestExternalCoins: parseAndIngestExternalCoins,
    exportUnifiedHistoryCsv: exportUnifiedHistoryCsv,
    sortAndPaginateRadarItems: sortAndPaginateRadarItems,
    getFundingRate: function (sym) { return state.fundingMap[normSym(sym)]; },
    getLiveTape: function () {
      return { symbol: state.aggSym, tps: state.liveTps, cvdUsd: Math.round(state.liveCvdUsd) };
    },
    getRadarPrefs: function () {
      return { sortMode: state.sortMode, limit: state.radarLimit };
    }
  };
});
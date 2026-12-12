/**
 * ENCRYPTOS QUANT v5 — COPILOTO CONVERSACIONAL QUANTITATIVO DO SUPERGRÁFICO
 * Arquivo Oficial: js/ui/chart-ai-chat.js (v1.1.0)
 * Global / Node:   window.EncryptosChartAIChat
 * Padrão UMD / IIFE Zero-Build • Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * Responsabilidades:
 *  1. Elimina o último erro 404 do chart.html e ativa a aba "💬 Chat" (PC Sidebar & Mobile Dock);
 *  2. Funde em tempo real toda a telemetria da moeda aberta: Candles, ATR, ΔEMA29 (Anti-Esticada),
 *     Escada F1–F6, LTA/LTB Causais, Cofre Neural 16D, Cérebro ML 16D, Derivativos eAssets
 *     (EXP_BTC, OI, LSR, HFT TPS, Range R3–R5), Paredes ASK/BID, EQH/EQL, Funding e Walk-Forward OOS;
 *  3. Opera 100% grátis via Cérebro Quant Local Determinístico (Relatório 12 Pontos, Via A Sweep/Base,
 *     Via B Rompimento F4/LTB, Auditoria de Traps/Liquidez e Escada de Surf 0–4 pós-0,15% custos),
 *     com suporte opcional a API Key própria (Gemini / Groq / OpenAI) e fallback automático;
 *  4. Plota os níveis táticos (Via A / Via B) direto nos candles via __EQ_CHART_BRIDGE__.plotCustomPlan
 *     e envia ordens determinísticas 4D para o Paper Bot com 1 toque.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosChartAIChat = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosChartAIChat = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.1.0';
  var CFG_KEY = 'eq5_chart_ai_chat_cfg_v11';
  var HIST_KEY = 'eq5_chart_ai_chat_hist_v11';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage

  var state = {
    mounted: false,
    busy: false,
    cfgOpen: false,
    lastAutoSymTf: '',
    lastPlans: { viaA: null, viaB: null },
    cfg: loadCfg(),
    messages: loadHistory()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE • ZERO ALERT/CONFIRM)
   * ========================================================================= */
  function lsGet(key, fb) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return fb;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function lsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function loadCfg() {
    var def = {
      provider: 'LOCAL', // 'LOCAL' | 'GEMINI' | 'GROQ' | 'OPENAI'
      apiKey: '',
      capitalUsd: 1000,
      riskPct: 0.5,
      leverage: 10
    };
    var saved = lsGet(CFG_KEY, null);
    return (saved && typeof saved === 'object') ? Object.assign(def, saved) : def;
  }

  function loadHistory() {
    var h = lsGet(HIST_KEY, null);
    return Array.isArray(h) ? h.slice(-24) : [];
  }

  function saveHistory() {
    if (state.messages.length > 24) {
      state.messages = state.messages.slice(-24);
    }
    lsSet(HIST_KEY, state.messages);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function num(v, fb) {
    var fallback = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return fallback;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fallback;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : fallback;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, d, suf) {
    var dec = d === undefined ? 2 : d;
    var suffix = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(dec) + suffix;
  }

  function toast(msg, tone) {
    if (root && root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.toast === 'function') {
      root.__EQ_CHART_BRIDGE__.toast(msg, tone || 'ok');
      return;
    }
    if (typeof document === 'undefined') return;
    var wrap = document.getElementById('toast-wrap');
    if (!wrap) return;
    var el = document.createElement('div');
    var cls = tone === 'err' ? 'badge-bad' : (tone === 'warn' ? 'badge-warn' : 'badge-great');
    el.className = 'pointer-events-auto px-3 py-2 rounded-xl bg-terminal-900 border shadow-xl font-mono text-[11px] font-bold ' + cls;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { try { el.remove(); } catch (_) {} }, 3000);
  }

  function calcEmaLast(closes, period) {
    if (!Array.isArray(closes) || !closes.length) return 0;
    var k = 2 / (period + 1);
    var e = closes[0];
    for (var i = 1; i < closes.length; i++) {
      e = closes[i] * k + e * (1 - k);
    }
    return e;
  }

  function calcAtr14(candles) {
    if (!Array.isArray(candles) || candles.length < 3) return 0;
    var atr = Math.max(1e-9, candles[0].high - candles[0].low);
    for (var i = 1; i < candles.length; i++) {
      var c = candles[i], pc = candles[i - 1].close;
      var tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      atr = (atr * 13 + tr) / 14;
    }
    return atr;
  }

  function calcRsi14(closes) {
    if (!Array.isArray(closes) || closes.length < 15) return 50;
    var ag = 0, al = 0;
    for (var i = 1; i < closes.length; i++) {
      var d = closes[i] - closes[i - 1];
      var g = d > 0 ? d : 0;
      var l = d < 0 ? -d : 0;
      if (i <= 14) {
        ag = (ag * (i - 1) + g) / i;
        al = (al * (i - 1) + l) / i;
      } else {
        ag = (ag * 13 + g) / 14;
        al = (al * 13 + l) / 14;
      }
    }
    if (al <= 1e-12) return 100;
    return Number((100 - 100 / (1 + ag / al)).toFixed(1));
  }

  /* =========================================================================
   * 2. COLETOR DE CONTEXTO TELEMÉTRICO COMPLETO + PLANOS VIA A / VIA B
   * ========================================================================= */
  function collectLiveTelemetry() {
    var bridge = (root && root.__EQ_CHART_BRIDGE__) || null;
    var snap = (bridge && typeof bridge.getState === 'function') ? bridge.getState() : {};
    var sym = String(snap.symbol || (typeof document !== 'undefined' && document.getElementById('sym-input') && document.getElementById('sym-input').value) || 'SOLUSDT').trim().toUpperCase();
    var tf = String(snap.tf || '15m');
    var candles = Array.isArray(snap.candles) ? snap.candles : [];
    var eas = snap.eassetsCoin || (root.EncryptosCloudSync && root.EncryptosCloudSync.getCoinSnapshot && root.EncryptosCloudSync.getCoinSnapshot(sym)) || {};

    var lastBar = candles.length ? candles[candles.length - 1] : null;
    var closedBar = candles.length >= 2 ? candles[candles.length - 2] : lastBar;
    var closes = candles.map(function (c) { return c.close; });
    var price = (lastBar && lastBar.close) || num(eas.price, 0);

    var ema9 = calcEmaLast(closes, 9) || price;
    var ema21 = calcEmaLast(closes, 21) || price;
    var ema29 = calcEmaLast(closes, 29) || price;
    var ema46 = calcEmaLast(closes, 46) || price;
    var atr = calcAtr14(candles) || (price * 0.012);
    var rsiCalc = candles.length >= 16 ? calcRsi14(closes) : num(eas['rsi:5m'], 52);

    var distEma29Pct = ema29 > 0 ? Number((((price - ema29) / ema29) * 100).toFixed(2)) : 0;
    var win24 = candles.slice(Math.max(0, candles.length - 25), Math.max(1, candles.length - 1));
    var sup24 = win24.length ? Math.min.apply(null, win24.map(function (b) { return b.low; })) : (price - atr * 1.5);
    var res24 = win24.length ? Math.max.apply(null, win24.map(function (b) { return b.high; })) : (price + atr * 2.0);

    // Taker Buy/Sell Ratio das últimas 3 velas fechadas
    var bSum = 0, sSum = 0;
    for (var i = Math.max(0, candles.length - 4); i <= Math.max(0, candles.length - 2); i++) {
      var cb = candles[i];
      if (!cb) continue;
      var tb = Math.min(cb.volume || 0, cb.takerBuyVol != null ? cb.takerBuyVol : (cb.volume || 0) * 0.5);
      bSum += tb;
      sSum += Math.max(0, (cb.volume || 0) - tb);
    }
    var takerRatio = sSum > 0 ? Number((bSum / sSum).toFixed(2)) : 1.15;

    // Pavio superior da última vela fechada
    var upperWickPct = 0;
    if (closedBar) {
      var sp = Math.max(1e-9, closedBar.high - closedBar.low);
      upperWickPct = Number((((closedBar.high - Math.max(closedBar.open, closedBar.close)) / sp) * 100).toFixed(0));
    }

    // Derivativos eAssets
    var oiTr5 = num(eas['oi_trend:5m'], null);
    var oiTr4h = num(eas['oi_trend:4h'], 0);
    var oiEff = oiTr5 !== null && oiTr5 !== 0 ? oiTr5 : Number((oiTr4h * 0.22).toFixed(2));
    var lsrVal = num(eas['lsr:5m'] != null ? eas['lsr:5m'] : eas.lsr, 1.35);
    var lsrTr5 = num(eas['lsr_trend:5m'] != null ? eas['lsr_trend:5m'] : eas.lsr_trend, 0);
    var eb5 = num(eas['exp_btc:5m'], 0);
    var eb1h = num(eas['exp_btc:1h'], 0);
    var eb4h = num(eas['exp_btc:4h'], eb1h);
    var exp5 = num(eas['exp:5m'], 0);
    var tps1 = num(eas['trades_second:1m'], 0);
    var tpsBase = Math.max(0.4, num(eas['trades_second:30m'] != null ? eas['trades_second:30m'] : eas['trades_second:5m'], 1));
    var tpsRatio = Number((tps1 / tpsBase).toFixed(2));
    var rngMax = Math.max(
      num(eas['range_level:5m'], 0),
      num(eas['range_level:15m'], 0),
      num(eas['range_level:1h'], 0),
      num(eas['range_level:4h'], 0)
    );
    var funding = snap.fundingRate != null ? Number(snap.fundingRate) : num(eas.funding_rate, 0);

    // Módulo 1: Escada F1 -> F6
    var phasePack = null;
    if (root.EncryptosPhasesF1F6 && typeof root.EncryptosPhasesF1F6.evaluateCoinPhases === 'function') {
      try {
        phasePack = root.EncryptosPhasesF1F6.evaluateCoinPhases({
          symbol: sym,
          coinEas: eas,
          candles5m: tf === '5m' ? candles : null,
          candles15m: tf === '15m' ? candles : null,
          candles1h: tf === '1h' ? candles : null,
          candles4h: tf === '4h' ? candles : null
        });
      } catch (_) {}
    }
    var phase = (phasePack && phasePack.highestPhase) || (eb5 > 0 && oiEff > 0 ? 'F3' : 'F2');
    var phaseVerdict = (phasePack && phasePack.verdictLabel) || 'Construindo Causa';

    // Módulo 2: LTA / LTB Causais
    var ltbPack = null;
    if (root.EncryptosTrendlinesLtb && typeof root.EncryptosTrendlinesLtb.computeAutoTrendlines === 'function' && candles.length >= 20) {
      try { ltbPack = root.EncryptosTrendlinesLtb.computeAutoTrendlines(candles, tf); } catch (_) {}
    }
    var ltbBroken = Boolean(ltbPack && (ltbPack.brokenLtb || (ltbPack.ltb && ltbPack.ltb.broken)));
    var ltbLinePx = (ltbPack && ltbPack.ltb && ltbPack.ltb.currentLinePrice) || 0;

    // Paredes do Order Book & EQH/EQL
    var walls = Array.isArray(snap.walls) ? snap.walls : [];
    var askWalls = walls.filter(function (w) { return w && w.side === 'ASK' && w.price > price; }).sort(function (a, b) { return b.usd - a.usd; });
    var bidWalls = walls.filter(function (w) { return w && w.side === 'BID' && w.price < price; }).sort(function (a, b) { return b.usd - a.usd; });
    var topAsk = askWalls[0] || null;
    var topBid = bidWalls[0] || null;
    var eqHigh = (snap.eqhEql && snap.eqhEql.eqHigh) || res24;
    var eqLow = (snap.eqhEql && snap.eqhEql.eqLow) || sup24;

    // Cofre Neural 16D + Engine Live / Backtest
    var aiCur = snap.aiCurrent || null;
    var aiSt = snap.aiStats || null;
    var knnSim = (aiCur && aiCur.neuralVault && aiCur.neuralVault.similarityPct) || null;
    if (knnSim === null && root.EncryptosNeuralVault && root.EncryptosBacktestEngine && candles.length >= 35) {
      try {
        var fm = root.EncryptosBacktestEngine.buildFeatureMatrix({
          symbol: sym, tf: tf, candles: candles, btcCandles: snap.btcCandles || [], eassetsSnapshot: eas
        });
        if (fm && fm.length) {
          knnSim = root.EncryptosNeuralVault.evaluateKnn16D(fm[fm.length - 1], 'LONG').similarityPct;
        }
      } catch (_) {}
    }

    // Diagnóstico Anti-Esticada & 6 Pilares
    var isStretched = distEma29Pct > 3.8 || rsiCalc > 69 || num(eas.__stage, 0) === 4 || funding >= 0.00045;
    var pillars = [
      { ok: sym === 'BTCUSDT' || eb5 > 0 || eb1h > 0.6, name: 'EXP_BTC > 0' },
      { ok: oiEff > 0.3, name: 'OI Dinheiro Novo' },
      { ok: lsrTr5 <= 0 || lsrVal < 1.32, name: 'LSR Squeeze' },
      { ok: (tpsRatio >= 1.2 || tps1 >= 10) && takerRatio >= 1.12, name: 'HFT + Taker ≥1.12' },
      { ok: rngMax >= 3, name: 'Causa R3–R5' },
      { ok: !isStretched && upperWickPct <= 42, name: 'Raiz Sem Trap' }
    ];
    var pillarsOk = pillars.filter(function (p) { return p.ok; }).length;

    // Construção Determinística dos Planos Via A (Sweep / Reload Base) e Via B (Rompimento SOS / F4)
    var baseAnchor = Math.min(ema29, topBid ? Math.max(sup24, topBid.price) : ema29);
    var viaAEntry = isStretched ? ema29 : Math.min(price, Number(((price * 0.45) + (baseAnchor * 0.55)).toFixed(8)));
    var viaAStopRaw = Math.min(sup24, eqLow) - atr * 0.22;
    var viaARisk = clamp(Math.abs(viaAEntry - viaAStopRaw), viaAEntry * 0.008, viaAEntry * 0.032);
    var viaAStop = viaAEntry - viaARisk;
    var viaALiq1 = viaAEntry + viaARisk * 1.55 + (viaAEntry * ROUNDTRIP_COST);
    var viaATarget = topAsk && topAsk.price > viaALiq1 * 1.015 ? topAsk.price * 0.9985 : (viaAEntry + viaARisk * 4.5);
    var viaARR = Number((((viaATarget - viaAEntry) - viaAEntry * ROUNDTRIP_COST) / (viaARisk + viaAEntry * ROUNDTRIP_COST)).toFixed(2));

    var f4Lvl = (phasePack && phasePack.levels && phasePack.levels.f4Breakout) || (ltbLinePx > price ? ltbLinePx * 1.0015 : res24);
    var viaBEntry = f4Lvl > price * 0.998 ? f4Lvl : price;
    var viaBRisk = clamp(Math.max(atr * 1.15, viaBEntry - Math.max(sup24, ema29 - atr * 0.3)), viaBEntry * 0.009, viaBEntry * 0.035);
    var viaBStop = viaBEntry - viaBRisk;
    var viaBLiq1 = viaBEntry + viaBRisk * 1.50 + (viaBEntry * ROUNDTRIP_COST);
    var viaBTarget = viaBEntry + viaBRisk * 4.8;
    var viaBRR = Number((((viaBTarget - viaBEntry) - viaBEntry * ROUNDTRIP_COST) / (viaBRisk + viaBEntry * ROUNDTRIP_COST)).toFixed(2));

    var viaAPlan = { side: 'LONG', label: 'Via A (Reload Base / EMA29)', entry: viaAEntry, stop: viaAStop, liq1: viaALiq1, liq2: viaAEntry + viaARisk * 2.8, target: viaATarget, rr: viaARR };
    var viaBPlan = { side: 'LONG', label: 'Via B (Ignição F4 / LTB)', entry: viaBEntry, stop: viaBStop, liq1: viaBLiq1, liq2: viaBEntry + viaBRisk * 2.9, target: viaBTarget, rr: viaBRR };
    state.lastPlans = { viaA: viaAPlan, viaB: viaBPlan };

    return {
      symbol: sym,
      tf: tf,
      price: price,
      atr: atr,
      rsi: rsiCalc,
      ema9: ema9,
      ema21: ema21,
      ema29: ema29,
      ema46: ema46,
      distEma29Pct: distEma29Pct,
      sup24: sup24,
      res24: res24,
      eqHigh: eqHigh,
      eqLow: eqLow,
      takerRatio: takerRatio,
      upperWickPct: upperWickPct,
      oiEff: oiEff,
      lsrVal: lsrVal,
      lsrTr5: lsrTr5,
      eb5: eb5,
      eb1h: eb1h,
      eb4h: eb4h,
      exp5: exp5,
      tps1: tps1,
      tpsRatio: tpsRatio,
      rngMax: rngMax,
      funding: funding,
      phase: phase,
      phaseVerdict: phaseVerdict,
      ltbBroken: ltbBroken,
      ltbLinePx: ltbLinePx,
      topAsk: topAsk,
      topBid: topBid,
      knnSim: knnSim,
      aiStats: aiSt,
      isStretched: isStretched,
      pillars: pillars,
      pillarsOk: pillarsOk,
      viaA: viaAPlan,
      viaB: viaBPlan
    };
  }

  /* =========================================================================
   * 3. MOTOR QUANTITATIVO LOCAL (12 PONTOS, PLANOS, LIQUIDEZ & ESCADA 0–4)
   * ========================================================================= */
  function buildLocalQuantResponse(promptText, ctx) {
    var q = String(promptText || '').toLowerCase();
    if (!ctx.price || ctx.price <= 0) {
      return {
        html: '<div class="sem-warn font-bold">⏳ Aguardando carregamento dos candles do gráfico para auditar ' + esc(ctx.symbol) + '.</div>',
        withActions: false
      };
    }

    var cap = Math.max(50, Number(state.cfg.capitalUsd) || 1000);
    var rPct = clamp(Number(state.cfg.riskPct) || 0.5, 0.1, 5.0) / 100;
    var unitRiskA = Math.abs(ctx.viaA.entry - ctx.viaA.stop) + ctx.viaA.entry * ROUNDTRIP_COST;
    var qtyA = unitRiskA > 0 ? ((cap * rPct) / unitRiskA) : 0;
    var qtyFmtA = ctx.price >= 100 ? qtyA.toFixed(3) : (ctx.price >= 1 ? qtyA.toFixed(2) : Math.round(qtyA));

    // Roteamento inteligente por intenção da pergunta
    var askLiquidity = /liquidez|book|parede|wall|funding|spoof|trap|armadilha|lsr|squeeze/.test(q);
    var askPlans = /plano|via a|via b|entrada|stop|alvo|lote|ordem|comprar|vender|operar/.test(q);
    var askSurf = /surf|escada|parcial|0x0|break|v[aá]cuo|condu/.test(q);

    if (askLiquidity && !askPlans) {
      var askStr = ctx.topAsk ? ('$' + fmtPx(ctx.topAsk.price) + ' ($' + Math.round(ctx.topAsk.usd / 1000) + 'K)') : ('EQH $' + fmtPx(ctx.eqHigh));
      var bidStr = ctx.topBid ? ('$' + fmtPx(ctx.topBid.price) + ' ($' + Math.round(ctx.topBid.usd / 1000) + 'K)') : ('EQL $' + fmtPx(ctx.eqLow));
      var fundPct = (ctx.funding * 100).toFixed(4) + '%';
      return {
        withActions: true,
        html:
          '<div class="space-y-1.5 leading-relaxed">' +
            '<div><strong class="text-white">🧲 Mapa de Liquidez &amp; Armadilhas — ' + esc(ctx.symbol) + ' (' + esc(ctx.tf.toUpperCase()) + ')</strong></div>' +
            '<div><span class="text-[#8a8a95]">[DADO OBSERVADO]</span> Ímã Superior (ASK/EQH): <strong class="sem-great">' + esc(askStr) + '</strong> · Defesa Inferior (BID/EQL): <strong class="sem-good">' + esc(bidStr) + '</strong> · Funding: <strong class="' + (ctx.funding >= 0.00045 ? 'sem-bad' : 'text-white') + '">' + esc(fundPct) + '</strong>.</div>' +
            '<div><span class="text-[#8a8a95]">[INTERPRETAÇÃO]</span> OI Trend <strong class="' + (ctx.oiEff > 0 ? 'sem-good' : 'sem-warn') + '">' + fmtSigned(ctx.oiEff, 2) + '</strong> com ΔLSR <strong class="' + (ctx.lsrTr5 <= 0 ? 'sem-great' : 'sem-warn') + '">' + fmtSigned(ctx.lsrTr5, 2) + '</strong> (LSR ' + ctx.lsrVal.toFixed(2) + ') e Taker Buy/Sell <strong>' + ctx.takerRatio.toFixed(2) + '</strong>.</div>' +
            '<div><span class="text-[#8a8a95]">[CONFIRMAÇÃO / VETO]</span> ' +
              (ctx.isStretched
                ? '<span class="sem-bad font-bold">⛔ VETO ANTI-TOPO:</span> Preço esticado (' + fmtSigned(ctx.distEma29Pct, 2, '%') + ' da EMA29 / RSI ' + ctx.rsi + '). Proibido perseguir rompimento; aguarde limpeza na base $' + fmtPx(ctx.viaA.entry) + '.'
                : '<span class="sem-great font-bold">✅ RAIZ LIMPA:</span> Distância saudável da EMA29 (' + fmtSigned(ctx.distEma29Pct, 2, '%') + '), pavio superior ' + ctx.upperWickPct + '% (&le; 42%) e corredor livre de ' + ctx.viaA.rr + 'R.') +
            '</div>' +
          '</div>'
      };
    }

    if (askSurf) {
      return {
        withActions: true,
        html:
          '<div class="space-y-1.5 leading-relaxed">' +
            '<div><strong class="text-white">🪜 Condução Fractal Escada 0–4 — ' + esc(ctx.symbol) + '</strong></div>' +
            '<div>• <strong>E0 (Raiz):</strong> Entrada colada na base ($' + fmtPx(ctx.viaA.entry) + ') com Stop técnico em <span class="sem-bad">$' + fmtPx(ctx.viaA.stop) + '</span>.</div>' +
            '<div>• <strong>E1 ➔ E2 (0x0 + Parcial 25%):</strong> Ao tocar <span class="sem-good">$' + fmtPx(ctx.viaA.liq1) + '</span>, realiza 25% única vez e trava o Stop em <strong>$' + fmtPx(ctx.viaA.entry * (1 + ROUNDTRIP_COST)) + '</strong> (cobrindo os 0,15% de taxas + slippage).</div>' +
            '<div>• <strong>E3 (Surf 75% Livres):</strong> Ignora micro-recuos de 5m e mantém pela EMA 29 ($' + fmtPx(ctx.ema29) + ') / EMA 46 ($' + fmtPx(ctx.ema46) + ') mirando <span class="sem-great">$' + fmtPx(ctx.viaA.target) + '</span> (' + ctx.viaA.rr + 'R).</div>' +
            '<div>• <strong>E4 (Trava de Vácuo):</strong> Só aperta o Stop no topo se o OI parar de subir com LSR virando positivo e RSI &ge; 74.</div>' +
          '</div>'
      };
    }

    if (askPlans) {
      return {
        withActions: true,
        html:
          '<div class="space-y-2 leading-relaxed">' +
            '<div><strong class="text-white">📐 Planos Determinísticos Pós-0,15% — ' + esc(ctx.symbol) + ' (' + esc(ctx.tf.toUpperCase()) + ')</strong></div>' +
            '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-2 space-y-1">' +
              '<div class="sem-great font-bold">1. ' + esc(ctx.viaA.label) + ' — ' + ctx.viaA.rr + 'R Líq.</div>' +
              '<div>Entrada: <strong>$' + fmtPx(ctx.viaA.entry) + '</strong> · Stop: <strong class="sem-bad">$' + fmtPx(ctx.viaA.stop) + '</strong></div>' +
              '<div>Parcial 25% + 0x0: <strong class="sem-good">$' + fmtPx(ctx.viaA.liq1) + '</strong> · Surf: <strong class="sem-great">$' + fmtPx(ctx.viaA.target) + '</strong></div>' +
              '<div class="text-[#8a8a95] text-[10px]">Lote Q (Banca $' + cap + ' · Risco ' + state.cfg.riskPct + '%): <strong class="text-white">' + qtyFmtA + ' ' + esc(ctx.symbol.replace(/USDT$/, '')) + '</strong></div>' +
            '</div>' +
            '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-2 space-y-1">' +
              '<div class="text-white font-bold">2. ' + esc(ctx.viaB.label) + ' — ' + ctx.viaB.rr + 'R Líq.</div>' +
              '<div>Gatilho Fechado: <strong>$' + fmtPx(ctx.viaB.entry) + '</strong> · Stop: <strong class="sem-bad">$' + fmtPx(ctx.viaB.stop) + '</strong></div>' +
              '<div>Parcial 25% + 0x0: <strong class="sem-good">$' + fmtPx(ctx.viaB.liq1) + '</strong> · Surf: <strong class="sem-great">$' + fmtPx(ctx.viaB.target) + '</strong></div>' +
            '</div>' +
          '</div>'
      };
    }

    // Padrão Completo: Relatório Operacional de 12 Pontos + 6 Pilares + Anti-Esticada
    var verdictBadge = ctx.isStretched
      ? '<span class="px-1.5 py-0.5 rounded badge-bad font-extrabold">VETO ESTICADA (AGUARDAR PULLBACK)</span>'
      : (ctx.pillarsOk >= 4
        ? '<span class="px-1.5 py-0.5 rounded badge-great font-extrabold">RAIZ APROVADA (' + ctx.pillarsOk + '/6 PILARES)</span>'
        : '<span class="px-1.5 py-0.5 rounded badge-warn font-extrabold">EM MOLA / VIGÍLIA (' + ctx.pillarsOk + '/6 PILARES)</span>');

    var btLine = ctx.aiStats
      ? ('Win ' + (ctx.aiStats.winRate || 0) + '% · OOS 30%: ' + fmtSigned(ctx.aiStats.oosNetPct || 0, 1, '%'))
      : 'Rode 🤖 Ler IA p/ curva OOS';

    return {
      withActions: true,
      html:
        '<div class="space-y-1.5 leading-relaxed">' +
          '<div class="flex flex-wrap items-center justify-between gap-1 pb-1 border-b border-terminal-800">' +
            '<strong class="text-white">🎯 Raio-X 12 Pts — ' + esc(ctx.symbol) + ' (' + esc(ctx.tf.toUpperCase()) + ')</strong>' +
            verdictBadge +
          '</div>' +
          '<div><span class="text-[#8a8a95]">1–2. [DADO OBSERVADO]</span> Preço <strong>$' + fmtPx(ctx.price) + '</strong> · Fase <strong class="text-white">' + esc(ctx.phase) + '</strong> (' + esc(ctx.phaseVerdict) + ') · ΔEMA29 <strong class="' + (ctx.isStretched ? 'sem-bad' : 'sem-great') + '">' + fmtSigned(ctx.distEma29Pct, 2, '%') + '</strong> · Range <strong>R' + ctx.rngMax + '</strong>' + (ctx.ltbBroken ? ' · <strong class="sem-great">↑ LTB Rompida</strong>' : '') + '.</div>' +
          '<div><span class="text-[#8a8a95]">3–5. [INTERPRETAÇÃO]</span> EXP_BTC 5m/1h: <strong class="' + (ctx.eb5 > 0 ? 'sem-good' : 'sem-warn') + '">' + fmtSigned(ctx.eb5, 1) + ' / ' + fmtSigned(ctx.eb1h, 1) + '</strong> · OI <strong class="' + (ctx.oiEff > 0 ? 'sem-good' : 'sem-warn') + '">' + fmtSigned(ctx.oiEff, 2) + '</strong> · ΔLSR <strong>' + fmtSigned(ctx.lsrTr5, 2) + '</strong> · HFT <strong>' + ctx.tps1.toFixed(0) + '/s (' + ctx.tpsRatio + 'x)</strong> · Taker <strong>' + ctx.takerRatio.toFixed(2) + '</strong>.</div>' +
          '<div><span class="text-[#8a8a95]">6–8. [HIPÓTESE &amp; ML]</span> ' + (ctx.knnSim !== null ? ('Match Cofre 16D: <strong class="sem-great">' + ctx.knnSim + '%</strong> · ') : '') + esc(btLine) + '.</div>' +
          '<div><span class="text-[#8a8a95]">9–11. [CONFIRMAÇÃO &amp; R/R]</span> <strong>Via A (Base):</strong> Ent $' + fmtPx(ctx.viaA.entry) + ' | Stop <span class="sem-bad">$' + fmtPx(ctx.viaA.stop) + '</span> | 0x0 $' + fmtPx(ctx.viaA.liq1) + ' | Surf <span class="sem-great">$' + fmtPx(ctx.viaA.target) + ' (' + ctx.viaA.rr + 'R)</span> · Lote Q=' + qtyFmtA + '.</div>' +
          '<div><span class="text-[#8a8a95]">12. [INCERTEZA]</span> Invalida abaixo de $' + fmtPx(ctx.viaA.stop) + ' ou se entrar pavio superior &gt; 42% com queda de OI.</div>' +
        '</div>'
    };
  }

  /* =========================================================================
   * 4. CHAMADA OPCIONAL A LLM EXTERNO (GEMINI / GROQ / OPENAI) C/ FALLBACK
   * ========================================================================= */
  async function queryOptionalExternalLlm(userPrompt, ctx) {
    var prov = state.cfg.provider;
    var key = String(state.cfg.apiKey || '').trim();
    if (prov === 'LOCAL' || !key || typeof fetch !== 'function') return null;

    var sysPrompt = [
      'Você é o Copiloto Quantitativo Encryptos Quant v5 (Futuros Perpétuos Binance USD-M).',
      'Responda em PT-BR compacto, direto, sem markdown exagerado, separando [DADO OBSERVADO], [INTERPRETAÇÃO], [CONFIRMAÇÃO] e [INCERTEZA].',
      'Priorize entradas na RAIZ (perto da EMA29/base, Range R3-R5, OI subindo, LSR caindo, Taker >= 1.15) e VETE perseguir moedas esticadas (ΔEMA29 > 3.8% ou RSI > 69). Desconte sempre 0,15% de custos.',
      'TELEMETRIA AO VIVO: ' + JSON.stringify({
        symbol: ctx.symbol, tf: ctx.tf, price: ctx.price, phase: ctx.phase, distEma29Pct: ctx.distEma29Pct,
        rsi: ctx.rsi, ltbBroken: ctx.ltbBroken, expBtc5m: ctx.eb5, expBtc1h: ctx.eb1h, oiTrend: ctx.oiEff,
        lsr: ctx.lsrVal, lsrTrend5m: ctx.lsrTr5, tps1m: ctx.tps1, tpsRatio: ctx.tpsRatio, takerRatio: ctx.takerRatio,
        rangeMax: ctx.rngMax, fundingRate: ctx.funding, knn16dPct: ctx.knnSim, isStretched: ctx.isStretched,
        viaA: ctx.viaA, viaB: ctx.viaB
      })
    ].join('\n');

    try {
      if (prov === 'GEMINI') {
        var gUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(key);
        var gRes = await fetch(gUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: sysPrompt + '\n\nPERGUNTA DO TRADER: ' + userPrompt }] }],
            generationConfig: { temperature: 0.25, maxOutputTokens: 520 }
          })
        });
        if (!gRes.ok) return null;
        var gData = await gRes.json();
        var gTxt = gData && gData.candidates && gData.candidates[0] && gData.candidates[0].content && gData.candidates[0].content.parts && gData.candidates[0].content.parts[0] && gData.candidates[0].content.parts[0].text;
        return gTxt ? esc(gTxt).replace(/\n/g, '<br/>') : null;
      }

      var endpoint = prov === 'GROQ'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      var model = prov === 'GROQ' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';
      var oRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: model,
          temperature: 0.25,
          max_tokens: 520,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      });
      if (!oRes.ok) return null;
      var oData = await oRes.json();
      var oTxt = oData && oData.choices && oData.choices[0] && oData.choices[0].message && oData.choices[0].message.content;
      return oTxt ? esc(oTxt).replace(/\n/g, '<br/>') : null;
    } catch (_) {
      return null;
    }
  }

  /* =========================================================================
   * 5. AÇÕES DIRETAS: PLOTAR NO GRÁFICO & ENVIAR ORDEM 4D AO PAPER BOT
   * ========================================================================= */
  function plotPlanOnChart(which) {
    var plan = which === 'B' ? state.lastPlans.viaB : state.lastPlans.viaA;
    if (!plan) {
      var ctx = collectLiveTelemetry();
      plan = which === 'B' ? ctx.viaB : ctx.viaA;
    }
    if (root && root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.plotCustomPlan === 'function') {
      root.__EQ_CHART_BRIDGE__.plotCustomPlan(plan);
      toast('📐 Linhas da ' + plan.label + ' plotadas nos candles!', 'ok');
    } else {
      toast('Gráfico ainda inicializando.', 'warn');
    }
  }

  function sendPlanToPaperBot(which) {
    var ctx = collectLiveTelemetry();
    var plan = which === 'B' ? ctx.viaB : ctx.viaA;
    if (!plan || !plan.entry || plan.entry <= 0) return;

    var cap = Math.max(50, Number(state.cfg.capitalUsd) || 1000);
    if (root.EncryptosBacktestEngine && typeof root.EncryptosBacktestEngine.calculateDeterministicOrder === 'function') {
      try {
        root.EncryptosBacktestEngine.calculateDeterministicOrder(plan, ctx.symbol, ctx.tf, cap);
      } catch (_) {}
    } else {
      var unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * ROUNDTRIP_COST;
      var qty = unitRisk > 0 ? ((cap * (Number(state.cfg.riskPct || 0.5) / 100)) / unitRisk) : 0;
      lsSet(PENDING_ORDER_KEY, {
        symbol: ctx.symbol,
        tf: ctx.tf,
        side: plan.side,
        entry: plan.entry,
        stop: plan.stop,
        liq1: plan.liq1,
        liq2: plan.liq2,
        target: plan.target,
        leverage: Number(state.cfg.leverage) || 10,
        stopMode: 'STRUCTURAL',
        beTriggerPct: 8,
        qty: Number(qty.toFixed(4)),
        ts: Date.now()
      });
    }

    if (root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      root.EncryptosPaperTelegram.openPaperPosition({
        symbol: ctx.symbol,
        tf: ctx.tf,
        side: plan.side,
        entry: plan.entry,
        stop: plan.stop,
        liq1: plan.liq1,
        liq2: plan.liq2,
        target: plan.target,
        leverage: Number(state.cfg.leverage) || 10,
        oiTrend: ctx.oiEff,
        strategyName: 'Copiloto Chat • ' + plan.label
      }, { manual: true, source: 'Chat IA Chart Pro' });
      toast('🚀 Posição ' + ctx.symbol + ' aberta no Paper Bot Live!', 'ok');
    } else {
      toast('🚀 Ordem 4D de ' + ctx.symbol + ' enviada para a ponte do Paper Bot!', 'ok');
    }
  }

  /* =========================================================================
   * 6. UI STEALTH CARBONO EM #side-panel-chat (DESKTOP & IPHONE BOTTOM-SHEET)
   * ========================================================================= */
  function renderMessagesList() {
    if (typeof document === 'undefined') return;
    var box = document.getElementById('eq-chat-msgs-box');
    if (!box) return;

    if (!state.messages.length) {
      box.innerHTML =
        '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-3 text-[#8a8a95] leading-relaxed">' +
          '<strong class="text-white block mb-1">🤖 Copiloto Quant Encryptos Pronto</strong>' +
          'Toque em um dos atalhos acima ou pergunte sobre entrada na raiz, LTB, liquidez, F1–F6 ou stop em escada para a moeda aberta.' +
        '</div>';
      return;
    }

    box.innerHTML = state.messages.map(function (m) {
      if (m.role === 'user') {
        return '<div class="ml-6 bg-terminal-850 border border-terminal-700 rounded-xl px-2.5 py-2 text-white">' +
          '<div class="text-[9px] text-[#8a8a95] mb-0.5">VOCÊ · ' + esc(m.hm || '') + '</div>' +
          '<div>' + esc(m.text) + '</div>' +
        '</div>';
      }
      return '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-2.5 space-y-2 text-[#e4e4e7]">' +
        '<div class="flex items-center justify-between text-[9px] text-[#8a8a95]">' +
          '<span>🤖 COPILOTO QUANT (' + esc(m.provider || 'LOCAL') + ')</span>' +
          '<span>' + esc(m.hm || '') + '</span>' +
        '</div>' +
        '<div>' + m.html + '</div>' +
        (m.withActions
          ? '<div class="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-terminal-800 text-[10px]">' +
              '<button type="button" data-chat-act="plotA" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#00ff88] font-bold">📐 Plotar Via A</button>' +
              '<button type="button" data-chat-act="plotB" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 text-white font-bold">🚀 Plotar Via B</button>' +
              '<button type="button" data-chat-act="orderA" class="px-2 py-1 rounded-lg bg-[#00ff88] text-[#050506] font-extrabold">🛡️ Paper Bot</button>' +
            '</div>'
          : '') +
      '</div>';
    }).join('');

    Array.prototype.forEach.call(box.querySelectorAll('[data-chat-act]'), function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-chat-act');
        if (act === 'plotA') plotPlanOnChart('A');
        else if (act === 'plotB') plotPlanOnChart('B');
        else if (act === 'orderA') sendPlanToPaperBot('A');
      };
    });

    box.scrollTop = box.scrollHeight;
  }

  async function askQuestion(rawText, isAutoGreeting) {
    if (state.busy) return;
    var text = String(rawText || '').trim();
    if (!text) return;

    mountChatInterface();
    var nowHm = new Date().toTimeString().slice(0, 5);

    if (!isAutoGreeting) {
      state.messages.push({ role: 'user', text: text, hm: nowHm });
      saveHistory();
      renderMessagesList();
    }

    state.busy = true;
    var sendBtn = typeof document !== 'undefined' ? document.getElementById('eq-chat-send-btn') : null;
    if (sendBtn) sendBtn.textContent = '...';

    try {
      var ctx = collectLiveTelemetry();
      var extHtml = (!isAutoGreeting && state.cfg.provider !== 'LOCAL') ? await queryOptionalExternalLlm(text, ctx) : null;
      var localRes = buildLocalQuantResponse(text, ctx);

      state.messages.push({
        role: 'assistant',
        provider: extHtml ? state.cfg.provider : 'QUANT LOCAL',
        hm: nowHm,
        html: extHtml || localRes.html,
        withActions: true
      });
      saveHistory();
      renderMessagesList();
    } finally {
      state.busy = false;
      if (sendBtn) sendBtn.textContent = 'Enviar';
    }
  }

  function mountChatInterface() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
    var host = document.getElementById('side-panel-chat');
    if (!host) return false;
    if (state.mounted && document.getElementById('eq-chat-msgs-box')) return true;

    state.mounted = true;
    host.innerHTML =
      '<div class="shrink-0 p-2 border-b border-terminal-800 bg-terminal-950/70 space-y-1.5">' +
        '<div class="flex items-center justify-between gap-1.5">' +
          '<span id="eq-chat-ctx-pill" class="text-[10px] font-extrabold text-white truncate">💬 Copiloto Quant • Ao Vivo</span>' +
          '<div class="flex items-center gap-1">' +
            '<button type="button" id="eq-chat-btn-cfg" class="px-2 py-0.5 rounded-md bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[9.5px] text-[#d4d4d8] font-bold">🔑 ' + esc(state.cfg.provider) + '</button>' +
            '<button type="button" id="eq-chat-btn-clear" class="px-2 py-0.5 rounded-md bg-terminal-900 hover:bg-terminal-850 border border-terminal-800 text-[9.5px] text-[#8a8a95] hover:text-white">Limpar</button>' +
          '</div>' +
        '</div>' +

        '<div id="eq-chat-cfg-drawer" class="hidden bg-terminal-900 border border-terminal-700 rounded-xl p-2 space-y-1.5 text-[10px]">' +
          '<div class="grid grid-cols-2 gap-1.5">' +
            '<div><label class="text-[#8a8a95] block mb-0.5">Motor IA</label>' +
              '<select id="eq-chat-prov-sel" class="w-full bg-terminal-950 border border-terminal-800 rounded-lg px-2 py-1 text-base sm:text-[10.5px] text-white font-bold outline-none">' +
                '<option value="LOCAL">Quant Local (Grátis)</option>' +
                '<option value="GEMINI">Gemini 2.5 Flash</option>' +
                '<option value="GROQ">Groq Llama 3.3 70B</option>' +
                '<option value="OPENAI">OpenAI GPT-4o-mini</option>' +
              '</select>' +
            '</div>' +
            '<div><label class="text-[#8a8a95] block mb-0.5">Banca Base ($)</label>' +
              '<input id="eq-chat-cap-inp" type="number" min="50" step="50" class="w-full bg-terminal-950 border border-terminal-800 rounded-lg px-2 py-1 text-base sm:text-[10.5px] text-white font-bold outline-none" />' +
            '</div>' +
          '</div>' +
          '<input id="eq-chat-key-inp" type="password" placeholder="API Key opcional (salva só neste aparelho)..." class="w-full bg-terminal-950 border border-terminal-800 rounded-lg px-2 py-1 text-base sm:text-[10.5px] text-white outline-none" />' +
          '<div class="flex justify-end"><button type="button" id="eq-chat-save-cfg" class="px-2.5 py-1 rounded-lg bg-[#00ff88] text-[#050506] font-extrabold">Salvar</button></div>' +
        '</div>' +

        '<div class="flex items-center gap-1 overflow-x-auto clean-scroll pb-0.5 text-[9.8px]">' +
          '<button type="button" data-qprompt="Faça o diagnóstico completo de 12 Pontos desta moeda na raiz" class="shrink-0 px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#00ff88] font-bold">🎯 Raiz 12 Pts</button>' +
          '<button type="button" data-qprompt="Calcule os planos Via A e Via B com entrada, stop, parcial e lote" class="shrink-0 px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 text-white font-semibold">📐 Via A / Via B</button>' +
          '<button type="button" data-qprompt="Audite as paredes de liquidez, LSR squeeze, funding e risco de armadilha" class="shrink-0 px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 text-[#d4d4d8] font-semibold">🧲 Liquidez &amp; Traps</button>' +
          '<button type="button" data-qprompt="Como conduzir o surf na Escada 0-4 após o 0x0?" class="shrink-0 px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 text-[#d4d4d8] font-semibold">🪜 Escada 0–4</button>' +
        '</div>' +
      '</div>' +

      '<div id="eq-chat-msgs-box" class="flex-1 min-h-0 overflow-y-auto clean-scroll p-2.5 space-y-2 select-text"></div>' +

      '<form id="eq-chat-form" class="shrink-0 p-2 border-t border-terminal-800 bg-terminal-950/90 flex items-center gap-1.5">' +
        '<input id="eq-chat-inp" type="text" autocomplete="off" placeholder="Pergunte sobre raiz, LTB, stop..." class="flex-1 bg-terminal-900 border border-terminal-800 focus:border-terminal-700 rounded-xl px-2.5 py-1.5 text-base sm:text-xs text-white outline-none select-text" />' +
        '<button id="eq-chat-send-btn" type="submit" class="px-3 py-1.5 rounded-xl bg-white hover:bg-[#e4e4e7] text-[#050506] font-extrabold text-xs transition shrink-0">Enviar</button>' +
      '</form>';

    var provSel = document.getElementById('eq-chat-prov-sel');
    var capInp = document.getElementById('eq-chat-cap-inp');
    var keyInp = document.getElementById('eq-chat-key-inp');
    if (provSel) provSel.value = state.cfg.provider || 'LOCAL';
    if (capInp) capInp.value = String(state.cfg.capitalUsd || 1000);
    if (keyInp) keyInp.value = state.cfg.apiKey || '';

    document.getElementById('eq-chat-btn-cfg').onclick = function () {
      state.cfgOpen = !state.cfgOpen;
      document.getElementById('eq-chat-cfg-drawer').classList.toggle('hidden', !state.cfgOpen);
    };

    document.getElementById('eq-chat-save-cfg').onclick = function () {
      state.cfg.provider = provSel.value;
      state.cfg.capitalUsd = Math.max(50, Number(capInp.value) || 1000);
      state.cfg.apiKey = keyInp.value.trim();
      lsSet(CFG_KEY, state.cfg);
      state.cfgOpen = false;
      document.getElementById('eq-chat-cfg-drawer').classList.add('hidden');
      document.getElementById('eq-chat-btn-cfg').textContent = '🔑 ' + state.cfg.provider;
      toast('✅ Configuração do Copiloto salva!', 'ok');
    };

    document.getElementById('eq-chat-btn-clear').onclick = function () {
      state.messages = [];
      state.lastAutoSymTf = '';
      saveHistory();
      renderMessagesList();
    };

    Array.prototype.forEach.call(host.querySelectorAll('[data-qprompt]'), function (b) {
      b.onclick = function () { askQuestion(b.getAttribute('data-qprompt'), false); };
    });

    document.getElementById('eq-chat-form').onsubmit = function (ev) {
      ev.preventDefault();
      var inp = document.getElementById('eq-chat-inp');
      var val = inp.value.trim();
      if (!val) return;
      inp.value = '';
      askQuestion(val, false);
    };

    updateHeaderContextPill();
    renderMessagesList();
    return true;
  }

  function updateHeaderContextPill() {
    if (typeof document === 'undefined') return;
    var pill = document.getElementById('eq-chat-ctx-pill');
    if (!pill) return;
    var ctx = collectLiveTelemetry();
    pill.textContent = '💬 ' + ctx.symbol + ' · ' + ctx.tf.toUpperCase() + ' · ' + ctx.phase + (ctx.isStretched ? ' (Esticada)' : ' (Raiz)');
  }

  /**
   * Chamado automaticamente pelo chart-sidebar.js ao abrir a aba "💬 Chat"
   */
  function openChatAndAsk(optionalQuestion) {
    mountChatInterface();
    updateHeaderContextPill();

    if (optionalQuestion && String(optionalQuestion).trim()) {
      askQuestion(String(optionalQuestion).trim(), false);
      return;
    }

    var ctx = collectLiveTelemetry();
    var key = ctx.symbol + ':' + ctx.tf;
    if (ctx.price > 0 && (state.messages.length === 0 || state.lastAutoSymTf !== key)) {
      state.lastAutoSymTf = key;
      askQuestion('Faça o diagnóstico completo de 12 Pontos desta moeda na raiz', true);
    }
  }

  function boot() {
    if (typeof document === 'undefined') return;
    mountChatInterface();

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq:main-candles-updated', function () {
        updateHeaderContextPill();
        var panel = document.getElementById('side-panel-chat');
        if (panel && !panel.classList.contains('hidden')) {
          var ctx = collectLiveTelemetry();
          var key = ctx.symbol + ':' + ctx.tf;
          if (ctx.price > 0 && state.lastAutoSymTf !== key) {
            state.lastAutoSymTf = key;
            askQuestion('Faça o diagnóstico completo de 12 Pontos desta moeda na raiz', true);
          }
        }
      });
      root.addEventListener('eq:chart-context-updated', updateHeaderContextPill);
    }
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  return {
    VERSION: VERSION,
    openChatAndAsk: openChatAndAsk,
    askQuestion: askQuestion,
    collectLiveTelemetry: collectLiveTelemetry,
    plotPlanOnChart: plotPlanOnChart,
    sendPlanToPaperBot: sendPlanToPaperBot
  };
});
/**
 * ENCRYPTOS QUANT v5 — PAPER BOT UNIFICADO (ESPELHO NUVEM 24/7 + ESCADA 4 DEGRAUS)
 * Arquivo Oficial: js/ui/paperbot-telegram-live.js (v3.1.0 — Passo 2 do Protocolo 24/7)
 * Global / Node:   window.EncryptosPaperBotLive
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS & Desktop • Stealth Carbono
 *
 * O que o Passo 2 corrige definitivamente neste módulo:
 *  1. FIM DOS DOIS PAPER BOTS BRIGANDO NO NAVEGADOR:
 *     - Desativa de vez o scanner paralelo antigo que abria ordens em `10x` fixo competindo com o
 *       `auto-scanner-loop.js` e com o `trade-panel.js`.
 *     - Opera por padrão em `CLOUD_MIRROR` (Espelho Direto 0ms do Bot 24/7 da Nuvem em
 *       `/encryptos_v5/telegram_cloud_state`), ou em `LOCAL_CLOSED_CANDLE` recebendo exclusivamente
 *       sinais validados na última vela fechada (`length - 2`) pelo `EncryptosAutoLoop`.
 *  2. FIM DA VIOLINADA NO 0x0 CURTO (+5% ROE = +0,50% SPOT):
 *     - Substitui o antigo preset fixo (`10x` + `0x0` em `+0,50%` Spot) pela Alavancagem Adaptativa
 *       pelo Stop Anti-Violino (`2x–12x`) + Escada de 4 Degraus pós-0,15% de custos:
 *       • Degrau 1 (+1,50% Spot): realiza 25% + trava 0x0 real (+0,18% Spot coberto);
 *       • Degrau 2 (+4,50% Spot): sobe stop para +1,60% Spot;
 *       • Degrau 3 (+6,50% Spot): realiza +15% + trava piso em +3,00% Spot;
 *       • Degrau 4 (>= +14,0% Spot): 60% livre em Surf sem teto.
 *  3. ATUALIZAÇÃO DE ROE EM 0ms + EXPORTAÇÃO .CSV COMPLETA (ABERTAS + FECHADAS):
 *     - Conectado ao stream global `eq:live-tickers-0ms` e `eq:cloud-bot-state` do Passo 1.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosPaperBotLive = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosPaperBotLive = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var STORE_KEY = 'eq5_unified_paperbot_v31';
  var RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var STYLE_ID = 'eq-paperbot-unified-style-v31';
  var ROUNDTRIP_COST_PCT = 0.15;

  var LADDER = {
    step1MfeSpot: 1.50,
    step1PartialFrac: 0.25,
    step1LockSpot: 0.18,
    step2MfeSpot: 4.50,
    step2LockSpot: 1.60,
    step3MfeSpot: 6.50,
    step3PartialFrac: 0.15,
    step3LockSpot: 3.00,
    step4MegaSpot: 14.0
  };

  var state = {
    booted: false,
    mode: 'CLOUD_MIRROR', // 'CLOUD_MIRROR' (Espelho Bot 24/7 Nuvem) | 'LOCAL_CLOSED_CANDLE'
    livePrices: {},
    cloudWatching: {},
    cloudHistory: [],
    cloudBotPaused: false,
    localData: loadLocalData()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS (SAFARI iOS SAFE, ZERO ALERT/CONFIRM/PROMPT)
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

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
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

  function fmtSign(v, dec, suf) {
    var n = num(v, 0);
    return (n >= 0 ? '+' : '') + n.toFixed(dec === undefined ? 1 : dec) + (suf || '');
  }

  function loadLocalData() {
    var saved = safeLsGet(STORE_KEY, null);
    if (saved && typeof saved === 'object') {
      return {
        mode: saved.mode === 'LOCAL_CLOSED_CANDLE' ? 'LOCAL_CLOSED_CANDLE' : 'CLOUD_MIRROR',
        baseBankUsd: Math.max(50, num(saved.baseBankUsd, 1000)),
        marginPerTradeUsd: Math.max(10, num(saved.marginPerTradeUsd, 100)),
        positions: Array.isArray(saved.positions) ? saved.positions : [],
        history: Array.isArray(saved.history) ? saved.history : []
      };
    }
    return {
      mode: 'CLOUD_MIRROR',
      baseBankUsd: 1000,
      marginPerTradeUsd: 100,
      positions: [],
      history: []
    };
  }

  function saveLocalData() {
    state.localData.mode = state.mode;
    safeLsSet(STORE_KEY, state.localData);
  }

  function buildFbUrl(nodePath) {
    var cfg = safeLsGet(CLOUD_CFG_KEY, {}) || {};
    var url = String(cfg.dbUrl || cfg.url || DEFAULT_DB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) {
      url = DEFAULT_DB_URL;
    }
    var sec = String(cfg.authSecret || cfg.secret || '').trim();
    return url + '/encryptos_v5/' + String(nodePath || '').replace(/^\/+/, '') + '.json' + (sec ? ('?auth=' + encodeURIComponent(sec)) : '');
  }

  async function patchCloudBotConfig(patch) {
    try {
      var res = await fetch(buildFbUrl('telegram_cloud_config'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({}, patch, { updatedAt: Date.now() }))
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  /* =========================================================================
   * 2. GESTÃO DA ESCADA DE 4 DEGRAUS (ZERO VIOLINADA EM +0,50% SPOT!)
   * ========================================================================= */
  function hasOpenPosition(rawSym) {
    var sym = normSym(rawSym);
    if (state.cloudWatching && state.cloudWatching[sym]) return true;
    return state.localData.positions.some(function (p) { return normSym(p.symbol) === sym; });
  }

  function checkDeterministicDisjuntores() {
    var riskObj = safeLsGet(RISK_STORE_KEY, null);
    if (riskObj && riskObj.risk) {
      if (num(riskObj.risk.dailyPnlPct, 0) <= -Math.abs(num(riskObj.risk.maxDailyDdPct, 1.5))) {
        return { ok: false, reason: 'DISJUNTOR_DIARIO_-1.5%' };
      }
      if (num(riskObj.risk.consecLosses, 0) >= num(riskObj.risk.maxConsecLosses, 2)) {
        return { ok: false, reason: 'TRAVA_2_STOPS_SEGUIDOS' };
      }
    }
    if (state.localData.positions.length >= 4) {
      return { ok: false, reason: 'LIMITE_4_ABERTAS' };
    }
    return { ok: true };
  }

  /**
   * Abre posição local APENAS quando vier de um sinal auditado na última vela fechada (`length - 2`).
   */
  function openValidatedSignal(sig) {
    if (!sig || !sig.triggered || !sig.closedCandleTime) {
      return { ok: false, reason: 'REJEITADO_SEM_VELA_FECHADA' };
    }
    var sym = normSym(sig.symbol);
    if (hasOpenPosition(sym)) {
      return { ok: false, reason: 'JA_ABERTA_' + sym };
    }
    var guard = checkDeterministicDisjuntores();
    if (!guard.ok) return guard;

    var entry = num(sig.entry, 0);
    var stop = num(sig.stop, 0);
    if (!(entry > 0) || !(stop > 0)) {
      return { ok: false, reason: 'PRECO_INVALIDO' };
    }

    var pos = {
      id: 'PBL_' + sym + '_' + sig.closedCandleTime,
      symbol: sym,
      tf: sig.tf || '15m',
      side: String(sig.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG',
      subBotId: sig.subBotId || 'G7',
      leverage: clamp(num(sig.leverage, 8), 2, 15),
      entry: entry,
      lastPrice: entry,
      peakPrice: entry,
      stop: stop,
      initialStop: stop,
      beTriggerSpotPct: Math.max(LADDER.step1MfeSpot, num(sig.beTriggerSpotPct, 1.50)),
      target: num(sig.target, entry * (sig.side === 'SHORT' ? 0.85 : 1.15)),
      marginUsd: state.localData.marginPerTradeUsd,
      remFrac: 1.0,
      realizedSpotPct: 0,
      mfePct: 0,
      maePct: 0,
      stepLevel: 0,
      beLocked: false,
      closedCandleTime: sig.closedCandleTime,
      strategyName: sig.strategyName || 'Vela Fechada',
      openedAt: Date.now()
    };

    state.localData.positions.unshift(pos);
    saveLocalData();
    renderWidget();
    return { ok: true, position: pos };
  }

  function closeLocalPosition(posId, customExitPx, reason) {
    var idx = state.localData.positions.findIndex(function (p) { return p.id === posId || p.symbol === posId; });
    if (idx === -1) return;
    var p = state.localData.positions.splice(idx, 1)[0];
    var exitPx = num(customExitPx, p.lastPrice || p.entry);
    var dir = p.side === 'SHORT' ? -1 : 1;

    var remMoveSpotPct = (((exitPx - p.entry) * dir) / p.entry) * 100;
    var totalNetSpotPct = Number((p.realizedSpotPct + remMoveSpotPct * p.remFrac - ROUNDTRIP_COST_PCT).toFixed(2));
    var roePct = Number((totalNetSpotPct * p.leverage).toFixed(1));
    var pnlUsd = Number(((p.marginUsd * roePct) / 100).toFixed(2));

    state.localData.history.unshift({
      id: p.id,
      symbol: p.symbol,
      tf: p.tf,
      side: p.side,
      leverage: p.leverage,
      entry: p.entry,
      exit: exitPx,
      stop: p.stop,
      mfePct: p.mfePct,
      stepLevel: p.stepLevel,
      beLocked: p.beLocked,
      roePct: roePct,
      pnlUsd: pnlUsd,
      reason: reason || 'Encerramento Manual',
      closedAt: Date.now()
    });
    if (state.localData.history.length > 200) state.localData.history.length = 200;

    /* Atualiza contadores de disjuntor no Guardião compartilhado */
    var riskObj = safeLsGet(RISK_STORE_KEY, null);
    if (riskObj && riskObj.risk) {
      riskObj.risk.dailyPnlUsd = Number((num(riskObj.risk.dailyPnlUsd, 0) + pnlUsd).toFixed(2));
      var baseCap = Math.max(50, num(riskObj.risk.baseCapital, 10000));
      riskObj.risk.dailyPnlPct = Number(((riskObj.risk.dailyPnlUsd / baseCap) * 100).toFixed(2));
      if (roePct <= -3.0) riskObj.risk.consecLosses = num(riskObj.risk.consecLosses, 0) + 1;
      else if (roePct >= 3.0) riskObj.risk.consecLosses = 0;
      safeLsSet(RISK_STORE_KEY, riskObj);
    }

    saveLocalData();
    renderWidget();
  }

  function stepLocalPositionsOnPrices(pricesBatch) {
    if (!state.localData.positions.length || !pricesBatch) return;
    var toClose = [];
    var changed = false;

    for (var i = 0; i < state.localData.positions.length; i++) {
      var p = state.localData.positions[i];
      var px = num(pricesBatch[p.symbol], 0);
      if (!(px > 0)) continue;

      p.lastPrice = px;
      var dir = p.side === 'SHORT' ? -1 : 1;
      var spotMovePct = (((px - p.entry) * dir) / p.entry) * 100;

      if (spotMovePct > p.mfePct) {
        p.mfePct = Number(spotMovePct.toFixed(2));
        p.peakPrice = px;
      }
      if (p.stepLevel === 0 && -spotMovePct > p.maePct) {
        p.maePct = Number((-spotMovePct).toFixed(2));
      }

      /* 1. Verifica Stop / Piso da Escada */
      if (dir === 1 ? (px <= p.stop) : (px >= p.stop)) {
        var rsn = p.stepLevel >= 3 ? 'Escada D3 (+3.0% Spot Travado)'
          : (p.stepLevel === 2 ? 'Escada D2 (+1.6% Spot Travado)'
            : (p.stepLevel === 1 ? '0x0 Pós-Parcial 25%' : 'Stop Anti-Violino'));
        toClose.push({ id: p.id, px: p.stop, reason: rsn });
        continue;
      }

      /* 2. Degrau 1 (+1,50% Spot): Parcial 25% + Trava 0x0 Real (+0,18% Spot) */
      if (p.stepLevel < 1 && spotMovePct >= p.beTriggerSpotPct) {
        p.realizedSpotPct = Number((p.realizedSpotPct + spotMovePct * LADDER.step1PartialFrac).toFixed(4));
        p.remFrac = Number((p.remFrac - LADDER.step1PartialFrac).toFixed(4));
        var lock1 = p.entry * (1 + dir * (LADDER.step1LockSpot / 100));
        p.stop = dir === 1 ? Math.max(p.stop, lock1) : Math.min(p.stop, lock1);
        p.stepLevel = 1;
        p.beLocked = true;
        changed = true;
      }

      /* 3. Degrau 2 (+4,50% Spot): Trava +1,60% Spot */
      if (p.stepLevel < 2 && spotMovePct >= LADDER.step2MfeSpot) {
        var lock2 = p.entry * (1 + dir * (LADDER.step2LockSpot / 100));
        p.stop = dir === 1 ? Math.max(p.stop, lock2) : Math.min(p.stop, lock2);
        p.stepLevel = 2;
        changed = true;
      }

      /* 4. Degrau 3 (+6,50% Spot): +15% Parcial + Piso +3,00% Spot */
      if (p.stepLevel < 3 && spotMovePct >= LADDER.step3MfeSpot) {
        p.realizedSpotPct = Number((p.realizedSpotPct + spotMovePct * LADDER.step3PartialFrac).toFixed(4));
        p.remFrac = Number((p.remFrac - LADDER.step3PartialFrac).toFixed(4));
        var lock3 = p.entry * (1 + dir * (LADDER.step3LockSpot / 100));
        p.stop = dir === 1 ? Math.max(p.stop, lock3) : Math.min(p.stop, lock3);
        p.stepLevel = 3;
        changed = true;
      }

      /* 5. Degrau 4 (>= +14% Spot): Trailing de 2,8% abaixo do pico para os 60% finais */
      if (p.mfePct >= LADDER.step4MegaSpot) {
        p.stepLevel = 4;
        var trailPx = p.peakPrice * (1 - dir * 0.028);
        if (dir === 1 ? (trailPx > p.stop) : (trailPx < p.stop)) {
          p.stop = trailPx;
          changed = true;
        }
      }

      /* 6. Alvo Máximo se definido */
      if (p.target > 0 && (dir === 1 ? (px >= p.target) : (px <= p.target))) {
        toClose.push({ id: p.id, px: p.target, reason: 'Alvo Surf Atingido' });
      }
    }

    for (var k = 0; k < toClose.length; k++) {
      closeLocalPosition(toClose[k].id, toClose[k].px, toClose[k].reason);
    }
    if (changed) {
      saveLocalData();
      renderWidget();
    }
  }

  /* =========================================================================
   * 3. CÁLCULO DE MÉTRICAS AO VIVO (0ms) & EXPORTAÇÃO .CSV COMPLETA
   * ========================================================================= */
  function computePositionDisplay(rawPos, isCloud) {
    var sym = normSym(rawPos.symbol);
    var entry = Math.max(1e-12, num(rawPos.entry, 1));
    var curPx = state.livePrices[sym] || num(rawPos.lastPrice, entry);
    var lev = Math.max(1, num(rawPos.leverage, 8));
    var side = String(rawPos.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var dir = side === 'SHORT' ? -1 : 1;

    var curSpotPct = (((curPx - entry) * dir) / entry) * 100;
    var remFrac = rawPos.remFrac != null ? num(rawPos.remFrac, 1) : (rawPos.partialDone ? 0.75 : 1);
    var realizedSpot = num(rawPos.realizedSpotPct, 0);
    var netSpotPct = realizedSpot + curSpotPct * remFrac - ROUNDTRIP_COST_PCT;
    var roePct = Number((netSpotPct * lev).toFixed(1));
    var mfe = Math.max(num(rawPos.mfePct, 0), curSpotPct);

    var step = num(rawPos.stepLevel, 0);
    if (step === 0) {
      if (mfe >= 14.0) step = 4;
      else if (mfe >= 6.5) step = 3;
      else if (mfe >= 4.5) step = 2;
      else if (rawPos.beLocked || mfe >= 1.5) step = 1;
    }

    var stepLabels = [
      'D0 • Stop Anti-Violino',
      'D1 • 25% + 0x0 (+0,18%)',
      'D2 • Lucro +1,6% Travado',
      'D3 • 40% Bolso + Piso +3%',
      'D4 • Surf 60% Livre'
    ];

    return {
      id: rawPos.id || sym,
      symbol: sym,
      isCloud: Boolean(isCloud),
      side: side,
      leverage: lev,
      entry: entry,
      curPx: curPx,
      stop: num(rawPos.stop, 0),
      target: num(rawPos.target, 0),
      roePct: roePct,
      mfePct: Number(mfe.toFixed(2)),
      step: clamp(step, 0, 4),
      stepLabel: stepLabels[clamp(step, 0, 4)]
    };
  }

  function getActivePositionsList() {
    if (state.mode === 'CLOUD_MIRROR') {
      return Object.keys(state.cloudWatching || {}).map(function (k) {
        return computePositionDisplay(Object.assign({ symbol: k }, state.cloudWatching[k]), true);
      });
    }
    return state.localData.positions.map(function (p) {
      return computePositionDisplay(p, false);
    });
  }

  function getActiveHistoryList() {
    return state.mode === 'CLOUD_MIRROR' ? state.cloudHistory : state.localData.history;
  }

  function exportCompleteCsv() {
    var openRows = getActivePositionsList();
    var closedRows = getActiveHistoryList();
    var lines = [['Status', 'Origem', 'DataHora', 'Ativo', 'Lado', 'Alav', 'Entrada', 'Atual_ou_Saida', 'Stop', 'Degrau_Escada', 'ROE_Pct', 'Motivo']];

    openRows.forEach(function (o) {
      lines.push([
        'ABERTA_AO_VIVO', o.isCloud ? 'NUVEM_24X7' : 'LOCAL_VELA_FECHADA', new Date().toISOString(),
        o.symbol, o.side, o.leverage + 'x', o.entry, o.curPx, o.stop, 'D' + o.step, o.roePct.toFixed(2), o.stepLabel
      ]);
    });

    closedRows.forEach(function (c) {
      var iso = c.closedAt ? new Date(c.closedAt).toISOString() : '';
      lines.push([
        'ENCERRADA', state.mode, iso, c.symbol || '', c.side || 'LONG', (c.leverage || 8) + 'x',
        c.entry || '', c.exit || '', c.stop || '', 'D' + num(c.stepLevel, c.beLocked ? 1 : 0),
        num(c.roePct, 0).toFixed(2), String(c.reason || '').replace(/[,;\n]/g, ' ')
      ]);
    });

    var blob = new Blob(['\uFEFF' + lines.map(function (r) { return r.join(','); }).join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'encryptos_paperbot_24x7_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* =========================================================================
   * 4. INTERFACE STEALTH CARBONO (MONTAGEM NÃO-DESTRUTIVA NO INDEX.HTML)
   * ========================================================================= */
  function findMountContainer() {
    if (typeof document === 'undefined') return null;
    var candidates = [
      '#paperbot-telegram-live-host',
      '#paper-bot-live-root',
      '#telegram-paperbot-panel',
      '#paperbot-container'
    ];
    for (var i = 0; i < candidates.length; i++) {
      var el = document.querySelector(candidates[i]);
      if (el) return el;
    }
    var riskTab = document.getElementById('view-risk');
    if (riskTab) {
      var created = document.createElement('div');
      created.id = 'paperbot-telegram-live-host';
      created.style.marginTop = '12px';
      riskTab.appendChild(created);
      return created;
    }
    return null;
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.eq-pbu-card { background:#0c0c0e; border:1px solid #232329; border-radius:16px; padding:13px; color:#f4f4f5; font-family:"Inter",system-ui,sans-serif; }',
      '.eq-pbu-mono { font-family:"JetBrains Mono",monospace; font-variant-numeric:tabular-nums; }',
      '.eq-pbu-btn { height:30px; padding:0 10px; border-radius:9px; border:1px solid #32323b; background:#141418; color:#e4e4e7; font:700 11px "Inter",sans-serif; cursor:pointer; }',
      '.eq-pbu-btn.is-on { background:#ffffff; color:#050506; border-color:#ffffff; }',
      '.eq-pbu-pos { background:#050506; border:1px solid #232329; border-radius:12px; padding:10px 12px; display:flex; flex-direction:column; gap:6px; }',
      '.eq-pbu-steps { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; }',
      '.eq-pbu-step { height:5px; border-radius:99px; background:#232329; }',
      '.eq-pbu-step.s-warn { background:#f97316; }',
      '.eq-pbu-step.s-good { background:#22c55e; }',
      '.eq-pbu-step.s-great { background:#00ff88; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function updateLiveRoeDomOnly() {
    if (typeof document === 'undefined' || document.hidden) return;
    var list = getActivePositionsList();
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var roeEl = document.querySelector('[data-pbu-roe="' + m.id + '"]');
      var pxEl = document.querySelector('[data-pbu-px="' + m.id + '"]');
      if (roeEl) {
        roeEl.textContent = fmtSign(m.roePct, 1, '% ROE');
        roeEl.style.color = m.roePct >= 0.5 ? '#00ff88' : (m.roePct <= -0.5 ? '#ff1e42' : '#9ca3af');
      }
      if (pxEl) pxEl.textContent = '$' + fmtPx(m.curPx);
    }
  }

  function renderWidget() {
    var host = findMountContainer();
    if (!host) return;
    injectStyles();

    var openList = getActivePositionsList();
    var histList = getActiveHistoryList();
    var wins = 0, losses = 0, accRoe = 0;
    histList.slice(0, 30).forEach(function (h) {
      var r = num(h.roePct, 0);
      accRoe += r;
      if (r >= 2.0) wins++;
      else if (r <= -2.5) losses++;
    });
    var wr = (wins + losses) > 0 ? (Math.round((wins / (wins + losses)) * 100) + '%') : '--%';

    var cardsHtml = openList.length
      ? openList.map(function (m) {
          var roeCol = m.roePct >= 0.5 ? '#00ff88' : (m.roePct <= -0.5 ? '#ff1e42' : '#9ca3af');
          var sideCol = m.side === 'SHORT' ? '#ff1e42' : '#00ff88';
          var stepsHtml = [1, 2, 3, 4].map(function (lv) {
            var cls = m.step >= lv ? (lv === 4 ? 's-great' : (lv >= 2 ? 's-good' : 's-warn')) : '';
            return '<div class="eq-pbu-step ' + cls + '"></div>';
          }).join('');

          return '<div class="eq-pbu-pos eq-pbu-mono">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<div style="display:flex;align-items:center;gap:6px;">' +
                '<strong style="font-size:12.5px;color:#fff;">' + esc(m.symbol) + '</strong>' +
                '<span style="font-size:10px;font-weight:800;color:' + sideCol + ';">' + m.side + ' ' + m.leverage + 'x</span>' +
              '</div>' +
              '<strong data-pbu-roe="' + esc(m.id) + '" style="font-size:13px;color:' + roeCol + ';">' + fmtSign(m.roePct, 1, '% ROE') + '</strong>' +
            '</div>' +
            '<div style="display:flex;justify-content:space-between;font-size:10.5px;color:#8a8a95;">' +
              '<span>Ent $' + fmtPx(m.entry) + ' ➔ <strong data-pbu-px="' + esc(m.id) + '" style="color:#e4e4e7;">$' + fmtPx(m.curPx) + '</strong></span>' +
              '<span>Stop $' + fmtPx(m.stop) + '</span>' +
            '</div>' +
            '<div class="eq-pbu-steps">' + stepsHtml + '</div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10px;color:#8a8a95;">' +
              '<span>' + esc(m.stepLabel) + '</span>' +
              '<button type="button" data-pbu-close="' + esc(m.id) + '" data-pbu-cloud="' + (m.isCloud ? '1' : '0') + '" style="background:transparent;border:0;color:#ff1e42;font:700 10.5px \'JetBrains Mono\',monospace;cursor:pointer;">Encerrar</button>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<div class="eq-pbu-mono" style="padding:18px 10px;text-align:center;font-size:11px;color:#8a8a95;">Nenhuma posição aberta agora • Zero entradas sem gatilho em vela fechada (length - 2).</div>';

    host.innerHTML =
      '<section class="eq-pbu-card">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">' +
          '<div>' +
            '<strong style="font-size:13px;color:#fff;">Paper Bot Unificado • Escada 4 Degraus</strong>' +
            '<div class="eq-pbu-mono" style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Abertas: <strong style="color:#fff;">' + openList.length + '</strong> · WinRate: <strong style="color:#00ff88;">' + wr + '</strong> · Acumulado: <strong style="color:' + (accRoe >= 0 ? '#00ff88' : '#ff1e42') + ';">' + fmtSign(accRoe, 1, '% ROE') + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">' +
            '<button type="button" data-pbu-mode="CLOUD_MIRROR" class="eq-pbu-btn' + (state.mode === 'CLOUD_MIRROR' ? ' is-on' : '') + '">☁️ Espelho Nuvem 24/7</button>' +
            '<button type="button" data-pbu-mode="LOCAL_CLOSED_CANDLE" class="eq-pbu-btn' + (state.mode === 'LOCAL_CLOSED_CANDLE' ? ' is-on' : '') + '">🕯️ Local Vela Fechada</button>' +
            '<button type="button" id="btnPbuCsv" class="eq-pbu-btn eq-pbu-mono">CSV ↓</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px;">' + cardsHtml + '</div>' +
      '</section>';

    host.querySelectorAll('[data-pbu-mode]').forEach(function (btn) {
      btn.onclick = function () {
        state.mode = btn.getAttribute('data-pbu-mode');
        saveLocalData();
        renderWidget();
      };
    });

    var csvBtn = document.getElementById('btnPbuCsv');
    if (csvBtn) csvBtn.onclick = exportCompleteCsv;

    host.querySelectorAll('[data-pbu-close]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-pbu-close');
        if (btn.getAttribute('data-pbu-cloud') === '1') {
          patchCloudBotConfig({
            manualCommand: { id: 'PBU_' + Date.now(), action: 'CLOSE_SYM', symbol: id, ts: Date.now() }
          });
        } else {
          closeLocalPosition(id, null, 'Fechamento Manual');
        }
      };
    });
  }

  /* =========================================================================
   * 5. SINCRONIA NUVEM + BOOT
   * ========================================================================= */
  function ingestCloudState(botSt) {
    if (!botSt || typeof botSt !== 'object') return;
    state.cloudWatching = (botSt.watching && typeof botSt.watching === 'object') ? botSt.watching : {};
    if (Array.isArray(botSt.history)) state.cloudHistory = botSt.history;
    if (state.mode === 'CLOUD_MIRROR') renderWidget();
  }

  async function pullInitialCloudState() {
    if (root && root.__ENCRYPTOS_BOT_STATE__) {
      ingestCloudState(root.__ENCRYPTOS_BOT_STATE__);
      return;
    }
    try {
      var res = await fetch(buildFbUrl('telegram_cloud_state'), { cache: 'no-store' });
      if (res.ok) {
        var d = await res.json();
        if (d) ingestCloudState(d);
      }
    } catch (_) {}
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;
    state.mode = state.localData.mode || 'CLOUD_MIRROR';

    if (typeof window !== 'undefined') {
      renderWidget();
      pullInitialCloudState();

      window.addEventListener('eq:cloud-bot-state', function (ev) {
        if (ev && ev.detail && ev.detail.state) {
          ingestCloudState(ev.detail.state);
        }
      });

      window.addEventListener('eq:live-tickers-0ms', function (ev) {
        var batch = ev && ev.detail && ev.detail.prices;
        if (!batch) return;
        Object.assign(state.livePrices, batch);
        if (state.mode === 'LOCAL_CLOSED_CANDLE') {
          stepLocalPositionsOnPrices(batch);
        }
        updateLiveRoeDomOnly();
      });

      window.addEventListener('eq2:auto-signal', function (ev) {
        var hit = ev && ev.detail;
        if (hit && state.mode === 'LOCAL_CLOSED_CANDLE') {
          openValidatedSignal(hit);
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
    getMode: function () { return state.mode; },
    setMode: function (m) {
      state.mode = m === 'LOCAL_CLOSED_CANDLE' ? 'LOCAL_CLOSED_CANDLE' : 'CLOUD_MIRROR';
      saveLocalData();
      renderWidget();
    },
    hasOpenPosition: hasOpenPosition,
    openValidatedSignal: openValidatedSignal,
    closeLocalPosition: closeLocalPosition,
    exportCompleteCsv: exportCompleteCsv,
    renderWidget: renderWidget
  };
});
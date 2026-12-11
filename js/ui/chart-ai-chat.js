/**
 * COPILOTO CONVERSACIONAL DE MICROESTRUTURA — js/ui/chart-ai-chat.js (v1.0)
 * Zero Build Step | Compatível com Safari iOS & PC | Híbrido: Cérebro Quant Local + LLM API Opcional
 *
 * Lê em tempo real todos os dados da moeda aberta no chart.html:
 * - Candles, EMAs (9/21/50), RSI(14), ATR(14), Pavios de Rejeição e Compressão Range R3–R5
 * - Máquina de Estados: Região de Decisão (Caixa Teto/Base) vs. Rompimento na Saída vs. Exaustão
 * - Fluxo de Derivativos: Open Interest (ΔOI%), Long/Short Ratio (LSR), Funding Rate e CVD Agressor
 * - Liquidez Granular: Paredes ASK/BID Multi-Corretoras + CoinGlass + Piscinas EQH/EQL
 * - Força Relativa vs BTCUSDT + Séries do eAssets / Timeline 1m + Backtest OOS 30%
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosChartAIChat = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const LLM_CFG_KEY = 'eq_chart_ai_llm_cfg_v1';
  const CHAT_MEM_KEY = 'eq_chart_ai_cap_risk_v1';

  const QUICK_PROMPTS = [
    { label: '🧠 Vale entrar agora?', q: 'Vale entrar agora nessa moeda ou melhor aguardar? Analise fluxo, região de decisão e liquidez.' },
    { label: '🧲 Liquidez & Paredes', q: 'Onde estão as maiores paredes de liquidez, stops (EQH/EQL) e qual lado está mais vulnerável?' },
    { label: '🪤 Risco de Trap?', q: 'Existe sinal de Long Trap, Short Trap ou absorção institucional escondida nos candles atuais?' },
    { label: '📋 12 Pontos', q: 'Gere o Relatório Operacional Obrigatório completo de 12 pontos para esta moeda agora.' },
    { label: '🎯 Calcular Ordem', q: 'Monte o plano de trade completo (Via A e Via B) com lote exato, Liq 1 (BE) e Surf Máximo.' }
  ];

  const state = {
    mounted: false,
    busy: false,
    activeSymbol: '',
    activeTf: '',
    showConfig: false,
    capitalUsd: 10000,
    riskPct: 0.5,
    llmCfg: loadLlmConfig(),
    historyBySym: {},
    lastPlansByMsgId: new Map()
  };

  /* =========================================================================
   * 1. PERSISTÊNCIA SEGURA E FORMATAÇÃO (SAFARI iOS SAFE)
   * ========================================================================= */
  function loadLlmConfig() {
    const def = { provider: 'gemini', apiKey: '', model: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(LLM_CFG_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...def, ...saved };
    } catch (_) {}
    return def;
  }

  function saveLlmConfig(cfg) {
    state.llmCfg = { ...state.llmCfg, ...cfg };
    try { localStorage.setItem(LLM_CFG_KEY, JSON.stringify(state.llmCfg)); } catch (_) {}
  }

  function loadCapRisk() {
    try {
      const saved = JSON.parse(localStorage.getItem(CHAT_MEM_KEY) || 'null');
      if (saved) {
        if (Number.isFinite(saved.capitalUsd) && saved.capitalUsd > 0) state.capitalUsd = saved.capitalUsd;
        if (Number.isFinite(saved.riskPct) && saved.riskPct > 0) state.riskPct = saved.riskPct;
      }
    } catch (_) {}
  }

  function saveCapRisk() {
    try {
      localStorage.setItem(CHAT_MEM_KEY, JSON.stringify({ capitalUsd: state.capitalUsd, riskPct: state.riskPct }));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    if (p >= 10000) return p.toFixed(1);
    if (p >= 100) return p.toFixed(2);
    if (p >= 1) return p.toFixed(3);
    if (p >= 0.01) return p.toFixed(5);
    return p.toFixed(6);
  }

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    const s = v < 0 ? '-' : '';
    const a = Math.abs(v);
    if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
    return `${s}$${a.toFixed(0)}`;
  }

  function fmtSigned(v, dec = 2, suf = '') {
    if (!Number.isFinite(v)) return '--';
    return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
  }

  function formatAiMarkdown(raw) {
    const safe = escapeHtml(raw);
    return safe
      .replace(/\*\*(.+?)\*\*/g, '<strong class="text-white font-bold">$1</strong>')
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-[#090c10] text-[#38bdf8] border border-[#202938] text-[10px]">$1</code>')
      .replace(/\[(DADO OBSERVADO|CONFIRMAÇÃO)\]/g, '<span class="px-1.5 py-0.2 rounded bg-[#00d992]/15 text-[#00d992] font-bold text-[9.5px]">[$1]</span>')
      .replace(/\[(INTERPRETAÇÃO|HIPÓTESE)\]/g, '<span class="px-1.5 py-0.2 rounded bg-[#38bdf8]/15 text-[#38bdf8] font-bold text-[9.5px]">[$1]</span>')
      .replace(/\[(INCERTEZA|ALERTA|VETO)\]/g, '<span class="px-1.5 py-0.2 rounded bg-[#f5b700]/20 text-[#f5b700] font-bold text-[9.5px]">[$1]</span>')
      .replace(/\n/g, '<br/>');
  }

  /* =========================================================================
   * 2. TELEMETRIA PROFUNDA EM TEMPO REAL DA MOEDA ABERTA NO CHART
   * ========================================================================= */
  function calcSimpleEma(vals, per) {
    if (!vals.length) return 0;
    const k = 2 / (per + 1);
    let e = vals[0];
    for (let i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k);
    return e;
  }

  function collectDeepCoinTelemetry() {
    const bridge = window.__EQ_CHART_BRIDGE__;
    const snap = bridge?.getState?.();
    if (!snap || !Array.isArray(snap.candles) || snap.candles.length < 20) {
      return null;
    }

    const sym = snap.symbol || 'BTCUSDT';
    const isBtc = sym === 'BTCUSDT';
    const tf = snap.tf || '15m';
    const c = snap.candles;
    const last = c[c.length - 1];
    const price = last.close;

    // 1. Usa a matriz completa do EncryptosBacktestEngine se disponível para precisão máxima
    let feat = null;
    let optBest = null;
    let liveStatus = snap.aiCurrent || null;
    let btStats = snap.aiStats || null;

    if (window.EncryptosBacktestEngine) {
      try {
        const opt = window.EncryptosBacktestEngine.runFullOptimization({
          symbol: sym,
          tf,
          mode: 'IGNITION_BOTH',
          candles: c,
          btcCandles: snap.btcCandles || [],
          oiPoints: snap.oiPoints || [],
          lsrPoints: snap.lsrPoints || [],
          fundingRate: snap.fundingRate,
          timelineRows: snap.timelineRows || [],
          eassetsSnapshot: snap.eassetsCoin || null,
          walls: snap.walls || [],
          eqhEql: snap.eqhEql || null,
          respectPanelMaster: true
        });
        if (opt && opt.ok) {
          feat = opt.features[opt.features.length - 1];
          optBest = opt.best;
          if (!liveStatus) liveStatus = opt.liveStatus;
          if (!btStats) btStats = opt.best?.stats || null;
        }
      } catch (_) {}
    }

    const closes = c.map((x) => x.close);
    const ema9 = feat?.ema9 ?? calcSimpleEma(closes.slice(-40), 9);
    const ema21 = feat?.ema21 ?? calcSimpleEma(closes.slice(-60), 21);
    const ema50 = calcSimpleEma(closes.slice(-120), 50);

    // ATR & Volatilidade
    let atrSum = 0;
    for (let i = Math.max(1, c.length - 14); i < c.length; i++) {
      atrSum += Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    }
    const atr = feat?.atr ?? Math.max(price * 0.003, atrSum / 14);
    const atrPct = (atr / price) * 100;

    // Variação recente e Pavios / Absorção
    const ref24 = c[Math.max(0, c.length - 25)].open;
    const chg24BarsPct = ((price - ref24) / Math.max(1e-9, ref24)) * 100;
    const spanLast = Math.max(last.high - last.low, price * 0.0002);
    const upperWickPct = ((last.high - Math.max(last.open, last.close)) / spanLast) * 100;
    const lowerWickPct = ((Math.min(last.open, last.close) - last.low) / spanLast) * 100;

    // CVD e Agressão nas últimas 6 velas
    let buyUsd6 = 0, totUsd6 = 0;
    for (let i = Math.max(0, c.length - 6); i < c.length; i++) {
      const v = Math.max(c[i].volume || 0, 1e-9);
      const b = Number.isFinite(c[i].takerBuyVol) && c[i].takerBuyVol > 0 ? c[i].takerBuyVol : v * (c[i].close >= c[i].open ? 0.54 : 0.46);
      buyUsd6 += b;
      totUsd6 += v;
    }
    const takerBuyPct6 = (buyUsd6 / Math.max(1e-9, totUsd6)) * 100;
    const cvdDelta6Usd = 2 * buyUsd6 - totUsd6;
    const cvdImb6Pct = (cvdDelta6Usd / Math.max(1e-9, totUsd6)) * 100;

    // Derivativos: OI + LSR + Funding
    const oiPts = snap.oiPoints || [];
    const lsrPts = snap.lsrPoints || [];
    const oiLast = oiPts.length ? oiPts[oiPts.length - 1].value : null;
    const oiPrev4 = oiPts.length >= 5 ? oiPts[oiPts.length - 5].value : null;
    const oiPrev12 = oiPts.length >= 13 ? oiPts[oiPts.length - 13].value : null;
    const oiChg4Pct = (oiLast && oiPrev4) ? ((oiLast - oiPrev4) / oiPrev4) * 100 : null;
    const oiChg12Pct = (oiLast && oiPrev12) ? ((oiLast - oiPrev12) / oiPrev12) * 100 : null;

    const lsrLast = lsrPts.length ? lsrPts[lsrPts.length - 1].value : null;
    const lsrPrev4 = lsrPts.length >= 5 ? lsrPts[lsrPts.length - 5].value : null;
    const lsrChg4Pct = (lsrLast && lsrPrev4) ? ((lsrLast - lsrPrev4) / lsrPrev4) * 100 : null;
    const funding = snap.fundingRate;

    // Diagnóstico Institucional de Derivativos
    let derivRegime = 'NEUTRO / INDEFINIDO';
    if (oiChg4Pct !== null && lsrChg4Pct !== null) {
      if (oiChg4Pct > 0.08 && lsrChg4Pct < -0.05) {
        derivRegime = 'ACUMULAÇÃO INSTITUCIONAL (OI Subindo + LSR Caindo — Combustível de Short Squeeze)';
      } else if (oiChg4Pct < -0.15 && (lsrLast || 0) >= 1.90) {
        derivRegime = 'DISTRIBUIÇÃO / VAREJO PRESO NO TOPO (OI Caindo + LSR Alto — Risco de Long Flush)';
      } else if (oiChg4Pct > 0.15 && lsrChg4Pct > 0.12 && (funding || 0) >= 0.00025) {
        derivRegime = 'EUFORIA ALAVANCADA (OI↑ + LSR↑ + Funding Positivo — Cuidado com Long Trap)';
      } else if (oiChg4Pct < -0.10 && lsrChg4Pct < -0.10 && price > last.open) {
        derivRegime = 'SHORT COVERING (Alta movida a estope de vendidos, sem dinheiro novo líquido ainda)';
      }
    }

    // Comparação com BTCUSDT
    const btcC = snap.btcCandles || [];
    let btcRel12Pct = 0;
    let btcChg12Pct = 0;
    if (btcC.length >= 13 && c.length >= 13) {
      const bNow = btcC[btcC.length - 1].close;
      const bOld = btcC[btcC.length - 13].close;
      btcChg12Pct = ((bNow - bOld) / Math.max(1e-9, bOld)) * 100;
      const aOld = c[c.length - 13].close;
      const aChg12 = ((price - aOld) / Math.max(1e-9, aOld)) * 100;
      btcRel12Pct = aChg12 - btcChg12Pct;
    }

    // Mapa de Paredes de Liquidez e Piscinas EQH/EQL
    const walls = Array.isArray(snap.walls) ? snap.walls : [];
    const asksAbove = walls.filter((w) => w.side === 'ASK' && w.price > price).sort((a, b) => b.usd - a.usd);
    const bidsBelow = walls.filter((w) => w.side === 'BID' && w.price < price).sort((a, b) => b.usd - a.usd);
    const nearestAsk = [...asksAbove].sort((a, b) => a.price - b.price)[0] || null;
    const nearestBid = [...bidsBelow].sort((a, b) => b.price - a.price)[0] || null;
    const biggestAsk = asksAbove[0] || null;
    const biggestBid = bidsBelow[0] || null;
    const totalAskUsd = asksAbove.reduce((s, w) => s + w.usd, 0);
    const totalBidUsd = bidsBelow.reduce((s, w) => s + w.usd, 0);
    const magnetSide = totalAskUsd > totalBidUsd * 1.22
      ? 'ACIMA (Ímã Comprador / Liquidez de Venda Acima)'
      : totalBidUsd > totalAskUsd * 1.22
        ? 'ABAIXO (Ímã Vendedor / Liquidez de Compra Abaixo)'
        : 'EQUILIBRADO';

    // Região de Decisão & Armadilhas (Traps)
    const prev12 = c.slice(-13, -1);
    const boxHigh = feat?.decisionBoxHigh ?? Math.max(...prev12.map((x) => x.high));
    const boxLow = feat?.decisionBoxLow ?? Math.min(...prev12.map((x) => x.low));
    const boxWidthPct = boxLow > 0 ? ((boxHigh - boxLow) / boxLow) * 100 : 0;
    const inDecisionBox = Boolean(feat?.inDecisionZone || (boxWidthPct <= atrPct * 3.1 && price <= boxHigh && price >= boxLow));
    const releaseUp = Boolean(feat?.rangeReleaseUp);
    const releaseDown = Boolean(feat?.rangeReleaseDown);

    const passiveAbsorption = Math.abs((last.close - last.open) / price) * 100 < 0.16 && (feat?.volRatio >= 1.35 || feat?.tpsJumpRatio >= 1.4);
    const longTrapDetected =
      (last.high > boxHigh && last.close < boxHigh && upperWickPct >= 38) ||
      (upperWickPct >= 45 && cvdImb6Pct < 0) ||
      ((lsrLast || 0) >= 2.15 && (funding || 0) >= 0.00035 && price < ema9);
    const shortTrapDetected =
      (last.low < boxLow && last.close > boxLow && lowerWickPct >= 38) ||
      (lowerWickPct >= 45 && cvdImb6Pct > 2.0 && (oiChg4Pct || 0) >= 0);

    // Planos Determinísticos (Via A: Rompimento/Ignição | Via B: Reteste/Defesa) + Cálculo de Lote
    const scoreLong = liveStatus?.scoreLong ?? feat?.ignitionScoreLong ?? 50;
    const scoreShort = feat?.ignitionScoreShort ?? 45;
    const rsi = feat?.rsi ?? 50;
    const isExhausted = rsi > 74 || (feat?.distFromBaseAtr || 0) > 3.1 || ((funding || 0) >= 0.00045);

    const dominantSide = (scoreShort > scoreLong + 12 && scoreShort >= 66) || releaseDown ? 'SHORT' : 'LONG';

    // Construção Via A (Ignição / Saída da Caixa) e Via B (Sweep / Defesa Institucional)
    const buildSizedPlan = (label, side, entryP, stopP, l1P, l2P, maxP) => {
      const feeSlip = 0.0015;
      const techRisk = Math.max(price * 0.0025, Math.abs(entryP - stopP));
      const realUnitRisk = techRisk + entryP * feeSlip;
      const riskUsd = state.capitalUsd * (state.riskPct / 100);
      const rawQty = riskUsd / realUnitRisk;
      const maxQty = (state.capitalUsd * 3.0) / entryP;
      const qty = Math.min(rawQty, maxQty);
      const qtyFmt = entryP >= 100 ? Number(qty.toFixed(3)) : entryP >= 1 ? Number(qty.toFixed(2)) : Math.round(qty);
      const rr1Net = Number(Math.max(0, (Math.abs(l1P - entryP) - entryP * feeSlip) / realUnitRisk).toFixed(2));
      const rrMaxNet = Number(Math.max(0, (Math.abs(maxP - entryP) - entryP * feeSlip) / realUnitRisk).toFixed(2));
      return {
        label,
        side,
        entry: entryP,
        stop: stopP,
        liq1: l1P,
        liq1Label: '25% + Break-Even',
        liq2: l2P,
        liq2Label: 'Pool Intermediário',
        target: maxP,
        maxLabel: 'Surf Máximo',
        stopLabel: 'Stop Estrutural',
        rrLabel: `${rrMaxNet}R Líq.`,
        qty: qtyFmt,
        notionalUsd: Number((qtyFmt * entryP).toFixed(2)),
        maxLossUsd: Number((qtyFmt * realUnitRisk).toFixed(2)),
        rr1Net,
        rrMaxNet
      };
    };

    let viaA = null;
    let viaB = null;
    if (dominantSide === 'LONG') {
      const entryA = inDecisionBox ? boxHigh * 1.0008 : price;
      const stopA = Math.min(entryA - atr * 0.9, Math.max(boxLow * 0.998, entryA - atr * 1.9));
      const riskA = Math.abs(entryA - stopA);
      const l1A = nearestAsk && nearestAsk.price > entryA + riskA * 1.25 && nearestAsk.price < entryA + riskA * 2.5 ? nearestAsk.price : entryA + riskA * 1.55;
      const l2A = entryA + riskA * 3.25;
      const maxA = biggestAsk && biggestAsk.price > entryA + riskA * 4.2 ? biggestAsk.price * 0.999 : entryA + riskA * 6.2;
      viaA = buildSizedPlan(inDecisionBox ? 'Via A (Rompimento Teto Decisão)' : 'Via A (Ignição Direta)', 'LONG', entryA, stopA, l1A, l2A, maxA);

      const defBid = nearestBid && nearestBid.price > boxLow * 0.985 ? nearestBid.price * 1.0005 : Math.min(ema21, boxLow * 1.001);
      const stopB = defBid - Math.max(atr * 0.85, defBid * 0.0045);
      const riskB = Math.abs(defBid - stopB);
      viaB = buildSizedPlan('Via B (Reteste / Sweep na Defesa)', 'LONG', defBid, stopB, defBid + riskB * 1.6, Math.max(boxHigh, defBid + riskB * 3.3), maxA);
    } else {
      const entryA = inDecisionBox ? boxLow * 0.9992 : price;
      const stopA = Math.max(entryA + atr * 0.9, Math.min(boxHigh * 1.002, entryA + atr * 1.9));
      const riskA = Math.abs(stopA - entryA);
      const l1A = entryA - riskA * 1.55;
      const l2A = entryA - riskA * 3.25;
      const maxA = biggestBid && biggestBid.price < entryA - riskA * 4.2 ? biggestBid.price * 1.001 : entryA - riskA * 6.0;
      viaA = buildSizedPlan(inDecisionBox ? 'Via A (Perda da Base Decisão)' : 'Via A (Flush Vendedor)', 'SHORT', entryA, stopA, l1A, l2A, maxA);

      const defAsk = nearestAsk && nearestAsk.price < boxHigh * 1.015 ? nearestAsk.price * 0.9995 : Math.max(ema21, boxHigh * 0.999);
      const stopB = defAsk + Math.max(atr * 0.85, defAsk * 0.0045);
      const riskB = Math.abs(stopB - defAsk);
      viaB = buildSizedPlan('Via B (Rejeição Topo / UTAD)', 'SHORT', defAsk, stopB, defAsk - riskB * 1.6, Math.min(boxLow, defAsk - riskB * 3.3), maxA);
    }

    // Checa se há uma grande parede bloqueando logo na cara do preço (< 0.8 ATR)
    const wallBlockingLong = biggestAsk && dominantSide === 'LONG' && (biggestAsk.price - price) > 0 && (biggestAsk.price - price) < atr * 0.85;

    // Veredito Executivo Inteligente
    let actionVerdict = '⏳ AGUARDAR DEFINIÇÃO';
    let verdictTone = 'warn';
    if (isExhausted && dominantSide === 'LONG') {
      actionVerdict = '⛔ NÃO PERSEGUIR TOPO (Ativo Esticado / Risco de Correção — Usar apenas Via B no recuo)';
      verdictTone = 'err';
    } else if (longTrapDetected && dominantSide === 'LONG') {
      actionVerdict = '🪤 ALERTA DE LONG TRAP (Pavio de rejeição / Venda absorvendo topo — Aguardar retomada limpa)';
      verdictTone = 'err';
    } else if (inDecisionBox) {
      actionVerdict = `📦 EM REGIÃO DE DECISÃO ($${fmtPrice(boxLow)} – $${fmtPrice(boxHigh)}) — Proibido operar no meio! Armar gatilho na saída.`;
      verdictTone = 'warn';
    } else if (wallBlockingLong) {
      actionVerdict = `🧱 PAREDE PESADA LOGO ACIMA ($${fmtPrice(biggestAsk.price)} · ${fmtUsd(biggestAsk.usd)}) — Esperar romper ou recuar p/ Via B.`;
      verdictTone = 'warn';
    } else if ((liveStatus?.directTrigger || scoreLong >= 72) && cvdImb6Pct > 1.5 && dominantSide === 'LONG') {
      actionVerdict = '🚀 IGNIÇÃO CONFIRMADA A+ (Fluxo + Derivativos + Agressão alinhados no início da onda)';
      verdictTone = 'ok';
    } else if (shortTrapDetected && scoreLong >= 62) {
      actionVerdict = '🧲 SHORT TRAP / RECLAIM DETECTADO (Captura de stops inferiores com absorção compradora)';
      verdictTone = 'ok';
    } else if (dominantSide === 'SHORT' && scoreShort >= 68 && cvdImb6Pct < -1.5) {
      actionVerdict = '🩸 PRESSÃO DE LONG FLUSH (Fraqueza relativa + agressão vendedora dominante)';
      verdictTone = 'err';
    }

    return {
      symbol: sym,
      isBtc,
      tf,
      price,
      chg24BarsPct,
      ema9,
      ema21,
      ema50,
      rsi,
      atr,
      atrPct,
      tpsNow: feat?.tpsNow ?? 0,
      tpsJumpRatio: feat?.tpsJumpRatio ?? 1,
      trdLvl: feat?.trdLvl ?? 0,
      rangeLvl: Math.max(feat?.rangeLvl || 0, feat?.preMaxRangeLvl || 0),
      coilBars: feat?.coilDurationBars || 0,
      exp: feat?.exp ?? 0,
      expBtc: feat?.expBtc ?? 0,
      heldHigherLowVsBtc: Boolean(feat?.heldHigherLowVsBtc),
      btcChg12Pct,
      btcRel12Pct,
      takerBuyPct6,
      cvdDelta6Usd,
      cvdImb6Pct,
      upperWickPct,
      lowerWickPct,
      passiveAbsorption,
      longTrapDetected,
      shortTrapDetected,
      oiLast,
      oiChg4Pct,
      oiChg12Pct,
      lsrLast,
      lsrChg4Pct,
      funding,
      derivRegime,
      inDecisionBox,
      releaseUp,
      releaseDown,
      boxHigh,
      boxLow,
      boxWidthPct,
      asksAbove: asksAbove.slice(0, 5),
      bidsBelow: bidsBelow.slice(0, 5),
      biggestAsk,
      biggestBid,
      nearestAsk,
      nearestBid,
      totalAskUsd,
      totalBidUsd,
      magnetSide,
      eqhEql: snap.eqhEql || {},
      hasEassets: Boolean(snap.eassetsCoin),
      timelineCount: (snap.timelineRows || []).length,
      scoreLong,
      scoreShort,
      pillars: liveStatus?.pillars || { p1: feat?.p1L || 0, p2: feat?.p2L || 0, p3: feat?.p3L || 0, p4: feat?.p4L || 0 },
      btStats,
      bestStratName: optBest?.strategy?.name || liveStatus?.strategyName || 'Ignição Pura + Surf',
      dominantSide,
      isExhausted,
      actionVerdict,
      verdictTone,
      viaA,
      viaB
    };
  }

  /* =========================================================================
   * 3. MOTOR DE RACIOCÍNIO QUANTITATIVO LOCAL (RESPOSTA IMEDIATA E INTELIGENTE)
   * ========================================================================= */
  function extractCustomRiskParamsFromText(question) {
    const q = String(question || '').toLowerCase();
    // Ex: "banca de 2500", "capital 5000", "$1500"
    const capM = q.match(/(?:banca|capital|conta|\$)\s*(?:de\s*)?\$?\s*(\d{2,7}(?:[.,]\d+)?)/i);
    if (capM && capM[1]) {
      const val = parseFloat(capM[1].replace(',', '.'));
      if (val >= 50 && val <= 10000000) {
        state.capitalUsd = val;
        saveCapRisk();
      }
    }
    // Ex: "risco de 1%", "risco 0.8%"
    const riskM = q.match(/risco\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*%/i);
    if (riskM && riskM[1]) {
      const rVal = parseFloat(riskM[1].replace(',', '.'));
      if (rVal >= 0.1 && rVal <= 5.0) {
        state.riskPct = rVal;
        saveCapRisk();
      }
    }
  }

  function build12PointInstitutionalAnswer(t) {
    const eqTxt = [
      t.eqhEql?.eqHigh ? `EQH $${fmtPrice(t.eqhEql.eqHigh)} (${t.eqhEql.eqHighTouches}x)` : '',
      t.eqhEql?.eqLow ? `EQL $${fmtPrice(t.eqhEql.eqLow)} (${t.eqhEql.eqLowTouches}x)` : ''
    ].filter(Boolean).join(' | ');

    return [
      `📋 **RELATÓRIO OPERACIONAL DE 12 PONTOS — ${t.symbol} (${t.tf.toUpperCase()})**`,
      `1. **ATIVO:** [DADO OBSERVADO] \`${t.symbol}\` cotado a **$${fmtPrice(t.price)}** (variação 24v: ${fmtSigned(t.chg24BarsPct, 2, '%')} | ATR: $${fmtPrice(t.atr)} / ${t.atrPct.toFixed(2)}%).`,
      `2. **CONTEXTO:** [DADO OBSERVADO] EMA9 ($${fmtPrice(t.ema9)}) ${t.ema9 >= t.ema21 ? 'acima' : 'abaixo'} da EMA21 ($${fmtPrice(t.ema21)}) | RSI(14): **${t.rsi.toFixed(1)}** | Compressão: **R${t.rangeLvl}** (${t.coilBars}v) | vs BTC (12v): **${fmtSigned(t.btcRel12Pct, 2, '%')}**${t.heldHigherLowVsBtc ? ' (🛡️ Fundo Ascendente vs BTC)' : ''}.`,
      `3. **LIQUIDEZ:** [DADO OBSERVADO] Acima: **${t.biggestAsk ? `$${fmtPrice(t.biggestAsk.price)} (${fmtUsd(t.biggestAsk.usd)} ${t.biggestAsk.mkt})` : `$${fmtPrice(t.boxHigh)}`}** | Abaixo: **${t.biggestBid ? `$${fmtPrice(t.biggestBid.price)} (${fmtUsd(t.biggestBid.usd)} ${t.biggestBid.mkt})` : `$${fmtPrice(t.boxLow)}`}**${eqTxt ? ` | Stops: ${eqTxt}` : ''}. Ímã: **${t.magnetSide}**.`,
      `4. **POSICIONAMENTO:** ${t.oiLast ? `[DADO OBSERVADO] OI: **${fmtUsd(t.oiLast)}** (4v: ${fmtSigned(t.oiChg4Pct, 2, '%')} / 12v: ${fmtSigned(t.oiChg12Pct, 2, '%')}) | LSR: **${t.lsrLast ? t.lsrLast.toFixed(2) : 'N/D'}** (${fmtSigned(t.lsrChg4Pct, 2, '%')})` : '[INCERTEZA] Sem série pública de OI/LSR para este contrato'} | Funding: **${t.funding !== null ? `${(t.funding * 100).toFixed(4)}%` : 'N/D'}**.`,
      `5. **ATIVIDADE & FLUXO:** [DADO OBSERVADO] TPS: **${t.tpsNow}/s** (${t.tpsJumpRatio.toFixed(2)}x basal · Nível HFT ${t.trdLvl}) | Taker Compra (6v): **${t.takerBuyPct6.toFixed(1)}%** | Saldo CVD (6v): **${fmtUsd(t.cvdDelta6Usd)} (${fmtSigned(t.cvdImb6Pct, 1, '%')})**.`,
      `6. **HIPÓTESE:** [HIPÓTESE] ${t.derivRegime}.${t.passiveAbsorption ? ' Detectada absorção passiva na vela atual (alto esforço com corpo curto).' : ''}`,
      `7. **CENÁRIO LONG:** Sustentação acima de $${fmtPrice(t.boxLow)}, entrada líquida de OI + CVD positivo e rompimento limpo acima de **$${fmtPrice(t.boxHigh)}** sem pavio superior >40%.`,
      `8. **CENÁRIO SHORT:** Rejeição abaixo de $${fmtPrice(t.boxHigh)} ou perda confirmada de **$${fmtPrice(t.boxLow)}** com aceleração vendedora e LSR elevado.`,
      `9. **GATILHO:** [CONFIRMAÇÃO] **${t.viaA.label}** em **$${fmtPrice(t.viaA.entry)}** ou **${t.viaB.label}** em **$${fmtPrice(t.viaB.entry)}**.`,
      `10. **INVALIDAÇÃO:** Stop técnico obrigatório (` + '`STOP_MARKET`' + `) em **$${fmtPrice(t.viaA.stop)}** (Via A) ou **$${fmtPrice(t.viaB.stop)}** (Via B). Perda máx travada em **-$${t.viaA.maxLossUsd}** (${state.riskPct}% de $${state.capitalUsd}).`,
      `11. **RISCO/RETORNO (Pós 0,15% custos):** Via A ➔ Liq 1 (BE): **$${fmtPrice(t.viaA.liq1)}** (${t.viaA.rr1Net}:1) | Surf Máx: **$${fmtPrice(t.viaA.target)}** (**${t.viaA.rrMaxNet}:1** líq. · Lote Q = \`${t.viaA.qty}\`).`,
      `12. **CONCLUSÃO:** **${t.actionVerdict}** (Score 4 Pilares: **${t.scoreLong}/100**${t.btStats ? ` · Backtest ${t.btStats.winRate}% Win / ${fmtSigned(t.btStats.netReturnPct, 1, '%')} Net` : ''}).`
    ].join('\n');
  }

  function generateLocalIntelligentReply(question, t) {
    const q = String(question || '').toLowerCase();

    // Intenção 1: Relatório de 12 Pontos
    if (/12\s*ponto|relat[oó]rio completo|parecer completo/.test(q)) {
      return { text: build12PointInstitutionalAnswer(t), plan: t.inDecisionBox || t.isExhausted ? t.viaB : t.viaA };
    }

    // Intenção 2: Liquidez, Paredes, Order Book, Heatmap, Stops
    if (/liquidez|parede|book|heatmap|ordem grande|baleia|eqh|eql|stop|im[aã]/.test(q)) {
      const topAsksTxt = t.asksAbove.length
        ? t.asksAbove.slice(0, 4).map((w) => `• **ASK $${fmtPrice(w.price)}** (+${w.distPct.toFixed(2)}%) — **${fmtUsd(w.usd)}** \`${w.mkt}\``).join('\n')
        : '• [INCERTEZA] Nenhuma parede ASK relevante filtrada no raio atual.';
      const topBidsTxt = t.bidsBelow.length
        ? t.bidsBelow.slice(0, 4).map((w) => `• **BID $${fmtPrice(w.price)}** (${w.distPct.toFixed(2)}%) — **${fmtUsd(w.usd)}** \`${w.mkt}\``).join('\n')
        : '• [INCERTEZA] Nenhuma parede BID relevante filtrada no raio atual.';

      const text = [
        `🧲 **MAPA DE LIQUIDEZ & VULNERABILIDADE — ${t.symbol} ($${fmtPrice(t.price)})**`,
        `• **Balanço do Livro:** Oferta Acima = **${fmtUsd(t.totalAskUsd)}** vs. Defesa Abaixo = **${fmtUsd(t.totalBidUsd)}**`,
        `• **Ímã Dominante:** [INTERPRETAÇÃO] **${t.magnetSide}**`,
        t.eqhEql?.eqHigh || t.eqhEql?.eqLow
          ? `• **Piscinas de Stops Técnicos:** ${t.eqhEql.eqHigh ? `EQH em **$${fmtPrice(t.eqhEql.eqHigh)}** (${t.eqhEql.eqHighTouches} toques)` : ''} ${t.eqhEql.eqLow ? `| EQL em **$${fmtPrice(t.eqhEql.eqLow)}** (${t.eqhEql.eqLowTouches} toques)` : ''}`
          : `• **Extremos da Caixa Recente:** Teto **$${fmtPrice(t.boxHigh)}** | Base **$${fmtPrice(t.boxLow)}** (largura ${t.boxWidthPct.toFixed(2)}%)`,
        `\n🔴 **Maiores Barreiras / Alvos Acima (ASK):**\n${topAsksTxt}`,
        `\n🟢 **Maiores Defesas / Piscinas Abaixo (BID):**\n${topBidsTxt}`,
        `\n🎯 **Leitura Tática:** ${
          t.biggestAsk && (t.biggestAsk.price - t.price) < t.atr * 0.9
            ? `[ALERTA] Há uma parede pesada de **${fmtUsd(t.biggestAsk.usd)}** colada em **$${fmtPrice(t.biggestAsk.price)}** — não compre na cara dela; espere absorver/romper ou busque o reteste em **$${fmtPrice(t.viaB.entry)}**.`
            : `Espaço livre favorável até a primeira zona de realização parcial em **$${fmtPrice(t.viaA.liq1)}**.`
        }`
      ].join('\n');
      return { text, plan: t.viaA };
    }

    // Intenção 3: Armadilhas (Trap, Pavio, Absorção, Manipulação, Spoofing)
    if (/trap|armadilha|absor[cç][aã]o|falso|manipula|agulhada|sweep|spring|utad|pavio/.test(q)) {
      const text = [
        `🪤 **AUDITORIA ANTI-TRAP & MICROESTRUTURA — ${t.symbol} (${t.tf.toUpperCase()})**`,
        `• **Pavio da Vela Atual:** Superior **${t.upperWickPct.toFixed(0)}%** | Inferior **${t.lowerWickPct.toFixed(0)}%**`,
        `• **Esforço vs. Resultado (CVD 6v):** Taker Compra **${t.takerBuyPct6.toFixed(1)}%** (${fmtSigned(t.cvdImb6Pct, 1, '%')} saldo líquido)${t.passiveAbsorption ? ' — [ALERTA] **Absorção Passiva detectada** (muitos negócios com deslocamento mínimo de preço).' : ''}`,
        `• **Risco de Long Trap (Topo):** ${t.longTrapDetected ? '🚨 **ALTO!** Rejeição superior ou comprados sobrecarregados no topo. Evite entrada a mercado.' : '✅ Baixo no momento (sem rejeição severa ou euforia extrema de funding).'}`,
        `• **Sinal de Short Trap / Spring (Fundo):** ${t.shortTrapDetected ? '🟢 **ATIVO!** Varredura abaixo do suporte seguida de retomada compradora com CVD positivo.' : 'Neutro (sem varredura de fundo confirmada na vela atual).'}`,
        `• **Posicionamento:** ${t.derivRegime}`,
        `\n💡 **Como agir sem cair em armadilha:** ${
          t.inDecisionBox
            ? `O ativo está dentro da Região de Decisão (**$${fmtPrice(t.boxLow)} – $${fmtPrice(t.boxHigh)}**). Só valide entrada se fechar candle cheio fora da caixa com TPS ≥ ${(t.tpsNow * 1.25).toFixed(1)}/s, ou após *sweep + reclaim* na borda.`
            : t.longTrapDetected
              ? `Aguarde limpeza até a defesa em **$${fmtPrice(t.viaB.entry)}** (Via B) antes de pensar em compra.`
              : `Exija manutenção acima de **$${fmtPrice(t.ema9)}** com OI sustentando.`
        }`
      ].join('\n');
      return { text, plan: t.longTrapDetected ? t.viaB : t.viaA };
    }

    // Intenção 4: Ordem, Lote, Stop, Alvo, Banca, Risco
    if (/ordem|lote|banca|capital|stop|alvo|calcular|tamanho|posi[cç][aã]o|plano/.test(q)) {
      const chosen = (t.isExhausted || t.inDecisionBox) ? t.viaB : t.viaA;
      const text = [
        `🎯 **PLANO DETERMINÍSTICO PÓS-CUSTOS (0,15%) — ${t.symbol}**`,
        `• **Banca Base:** \`$${state.capitalUsd.toLocaleString('en-US')}\` | **Risco Máx:** \`${state.riskPct}%\` (**-$${t.viaA.maxLossUsd}**) *(dica: digite "banca 2500 risco 1%" p/ recalcular)*`,
        `\n🚀 **${t.viaA.label} (${t.viaA.side}):**`,
        `• Entrada: **$${fmtPrice(t.viaA.entry)}** | Stop: **$${fmtPrice(t.viaA.stop)}**`,
        `• Lote Exato (Q): \`${t.viaA.qty}\` (Nocional: ${fmtUsd(t.viaA.notionalUsd)})`,
        `• 🛡️ Liq 1 (25% + BE): **$${fmtPrice(t.viaA.liq1)}** (${t.viaA.rr1Net}R) | 🧲 Liq 2: **$${fmtPrice(t.viaA.liq2)}** | 🌊 Surf: **$${fmtPrice(t.viaA.target)}** (**${t.viaA.rrMaxNet}R líq.**)`,
        `\n🧲 **${t.viaB.label} (${t.viaB.side} — Maior Assimetria):**`,
        `• Entrada no Recuo/Defesa: **$${fmtPrice(t.viaB.entry)}** | Stop: **$${fmtPrice(t.viaB.stop)}**`,
        `• Lote Exato (Q): \`${t.viaB.qty}\` | 🛡️ Liq 1: **$${fmtPrice(t.viaB.liq1)}** (${t.viaB.rr1Net}R) | 🌊 Surf: **$${fmtPrice(t.viaB.target)}** (**${t.viaB.rrMaxNet}R líq.**)`,
        `\n👇 Use os botões abaixo para **plotar as linhas direto no gráfico** ou **enviar para o Paper Bot**.`
      ].join('\n');
      return { text, plan: chosen };
    }

    // Intenção 5: Comparação com Bitcoin ou Força Relativa
    if (/\bbtc\b|bitcoin|for[cç]a relativa|desacopla/.test(q)) {
      const text = [
        `₿ **DIAGNÓSTICO DE FORÇA RELATIVA VS BITCOIN — ${t.symbol}**`,
        `• **Desempenho 12 velas (${t.tf.toUpperCase()}):** ${t.symbol} vs BTC = **${fmtSigned(t.btcRel12Pct, 2, '%')}** (BTC moveu ${fmtSigned(t.btcChg12Pct, 2, '%')}).`,
        `• **Inclinação EXP_BTC:** **${fmtSigned(t.expBtc, 2)}** | **EXP USD:** **${fmtSigned(t.exp, 2)}**.`,
        `• **Estrutura na Queda:** ${t.heldHigherLowVsBtc ? '🛡️ **[CONFIRMAÇÃO] Fundo Ascendente contra o BTC!** Enquanto o BTC pressionou mínimas, grandes players defenderam esta moeda.' : 'Acompanhando elasticidade normal do mercado.'}`,
        `• **Conclusão:** ${t.btcRel12Pct > 0.4 && t.expBtc > 0 ? 'Moeda **Líder / Mais Forte que o BTC** — excelente candidata para priorizar na ponta compradora.' : t.btcRel12Pct < -0.4 ? '[ALERTA] Moeda **Mais Fraca que o BTC** — evite compras até retomar EXP_BTC > 0 (ou priorize para Short caso o BTC perca suporte).' : 'Força neutra em relação ao BTC; aguarde ignição de TPS + OI.'}`
      ].join('\n');
      return { text, plan: t.viaA };
    }

    // Resposta Padrão Completa: Pergunta Central da Microestrutura ("Vale entrar agora?", etc.)
    const btLine = t.btStats
      ? `• **Histórico na Moeda (${t.bestStratName}):** Win Rate **${t.btStats.winRate}%** (${t.btStats.wins}W/${t.btStats.losses}L) | Retorno Líq: **${fmtSigned(t.btStats.netReturnPct, 1, '%')}** | Teste Cego OOS 30%: **${fmtSigned(t.btStats.oosNetPct, 1, '%')}**`
      : '';

    const chosenPlan = (t.inDecisionBox || t.isExhausted || t.longTrapDetected) ? t.viaB : t.viaA;

    const text = [
      `🧠 **RAIO-X DE MICROESTRUTURA — ${t.symbol} • ${t.tf.toUpperCase()} ($${fmtPrice(t.price)})**`,
      `**Veredito:** **${t.actionVerdict}**`,
      `\n**1. Quem está posicionado e vulnerável?**`,
      `• [DADO OBSERVADO] Score 4 Pilares: **${t.scoreLong}/100** (OI:${t.pillars.p1} · LSR:${t.pillars.p2} · TPS:${t.pillars.p3} · BTC:${t.pillars.p4}) | RSI: **${t.rsi.toFixed(1)}**${t.funding !== null ? ` | Funding: **${(t.funding * 100).toFixed(4)}%**` : ''}.`,
      `• [INTERPRETAÇÃO] ${t.derivRegime}.`,
      `\n**2. Evidência de Fluxo & Região de Decisão:**`,
      `• Velocidade: **${t.tpsNow}/s** (${t.tpsJumpRatio.toFixed(2)}x basal, HFT Lvl ${t.trdLvl}) | CVD 6v: **${fmtSigned(t.cvdImb6Pct, 1, '%')}** (${t.takerBuyPct6.toFixed(1)}% compra) | vs BTC: **${fmtSigned(t.btcRel12Pct, 2, '%')}**.`,
      `• Caixa / Compressão (R${t.rangeLvl}): **$${fmtPrice(t.boxLow)} ➔ $${fmtPrice(t.boxHigh)}** (${t.boxWidthPct.toFixed(2)}%).`,
      `\n**3. Onde está a Liquidez & Plano Mais Inteligente:**`,
      `• Ímã: **${t.magnetSide}** | Parede Acima: **${t.biggestAsk ? `$${fmtPrice(t.biggestAsk.price)} (${fmtUsd(t.biggestAsk.usd)})` : 'Livre'}** | Defesa Abaixo: **${t.biggestBid ? `$${fmtPrice(t.biggestBid.price)} (${fmtUsd(t.biggestBid.usd)})` : `$${fmtPrice(t.boxLow)}`}**.`,
      `• **${chosenPlan.label} (${chosenPlan.side}):** Entrada **$${fmtPrice(chosenPlan.entry)}** | Stop **$${fmtPrice(chosenPlan.stop)}** | 🛡️ Liq 1 (BE): **$${fmtPrice(chosenPlan.liq1)}** | 🌊 Surf: **$${fmtPrice(chosenPlan.target)}** (**${chosenPlan.rrMaxNet}R líq.** · Q = \`${chosenPlan.qty}\`).`,
      btLine
    ].filter(Boolean).join('\n');

    return { text, plan: chosenPlan };
  }

  /* =========================================================================
   * 4. CHAMADA OPCIONAL À IA GENERATIVA REAL (GEMINI / OPENAI / GROQ)
   * ========================================================================= */
  async function callExternalLlmIfConfigured(question, telemetry, chatHist) {
    const { provider, apiKey, model } = state.llmCfg;
    if (!apiKey || apiKey.trim().length < 12) return null;

    const systemPrompt = [
      'Você é o "Cripto Fluxo Liquidez Copiloto", especialista quantitativo sênior em microestrutura cripto, HFT, derivativos (OI, LSR, Funding), CVD, Liquidez/Orderbook e Região de Decisão (Range R4/R5).',
      'Responda SEMPRE em português claro, direto e cirúrgico para leitura rápida no iPhone.',
      'Pergunta central obrigatória: QUEM ESTÁ POSICIONADO, QUEM ESTÁ VULNERÁVEL, ONDE ESTÁ A LIQUIDEZ E QUAL EVIDÊNCIA MOSTRA QUE O FLUXO ESTÁ SE DESLOCANDO?',
      'Diferencie com tags exatas [DADO OBSERVADO], [INTERPRETAÇÃO], [HIPÓTESE], [CONFIRMAÇÃO] e [INCERTEZA].',
      'Nunca recomende perseguir candle esticado (RSI > 74) nem operar no meio de Região de Decisão estreita antes de romper ou fazer sweep+reclaim. Sempre inclua Entrada, Stop técnico e R/R líquido pós-custos (0,15%).',
      `TELEMETRIA EM TEMPO REAL DA MOEDA ABERTA NO GRÁFICO AGORA:\n${JSON.stringify({
        symbol: telemetry.symbol,
        tf: telemetry.tf,
        price: telemetry.price,
        rsi: telemetry.rsi,
        atrPct: Number(telemetry.atrPct.toFixed(2)),
        score4Pilares: telemetry.scoreLong,
        pillars: telemetry.pillars,
        inDecisionBox: telemetry.inDecisionBox,
        boxLow: telemetry.boxLow,
        boxHigh: telemetry.boxHigh,
        rangeLvl: telemetry.rangeLvl,
        coilBars: telemetry.coilBars,
        tps: telemetry.tpsNow,
        tpsJumpRatio: Number(telemetry.tpsJumpRatio.toFixed(2)),
        trdLvl: telemetry.trdLvl,
        takerBuyPct6: Number(telemetry.takerBuyPct6.toFixed(1)),
        cvdImb6Pct: Number(telemetry.cvdImb6Pct.toFixed(2)),
        oiUsd: telemetry.oiLast,
        oiChg4Pct: telemetry.oiChg4Pct,
        lsr: telemetry.lsrLast,
        lsrChg4Pct: telemetry.lsrChg4Pct,
        fundingRate: telemetry.funding,
        derivRegime: telemetry.derivRegime,
        btcRel12Pct: Number(telemetry.btcRel12Pct.toFixed(2)),
        heldHigherLowVsBtc: telemetry.heldHigherLowVsBtc,
        longTrapDetected: telemetry.longTrapDetected,
        shortTrapDetected: telemetry.shortTrapDetected,
        magnetSide: telemetry.magnetSide,
        asksAbove: telemetry.asksAbove.slice(0, 3),
        bidsBelow: telemetry.bidsBelow.slice(0, 3),
        eqhEql: telemetry.eqhEql,
        backtest: telemetry.btStats,
        actionVerdict: telemetry.actionVerdict,
        capitalUsd: state.capitalUsd,
        riskPct: state.riskPct,
        viaA: telemetry.viaA,
        viaB: telemetry.viaB
      })}`
    ].join('\n');

    const recentTurns = (chatHist || []).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-6);

    try {
      if (provider === 'gemini') {
        const mdl = (model || 'gemini-2.5-flash').trim();
        const contents = recentTurns.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.rawText || m.text }]
        }));
        contents.push({ role: 'user', parts: [{ text: question }] });

        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.25, maxOutputTokens: 1100 }
          })
        });
        if (!res.ok) return null;
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim();
        return reply || null;
      }

      // OpenAI ou Groq (formato Chat Completions compatível)
      const endpoint = provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      const defaultMdl = provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';

      const messages = [
        { role: 'system', content: systemPrompt },
        ...recentTurns.map((m) => ({ role: m.role, content: m.rawText || m.text })),
        { role: 'user', content: question }
      ];

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify({
          model: (model || defaultMdl).trim(),
          messages,
          temperature: 0.25,
          max_tokens: 1000
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    } catch (_) {
      return null;
    }
  }

  /* =========================================================================
   * 5. INTERFACE DO CHAT DENTRO DO PAINEL LATERAL DO CHART.HTML
   * ========================================================================= */
  function getHistoryForCurrentCoin(sym) {
    if (!state.historyBySym[sym]) {
      state.historyBySym[sym] = [];
    }
    return state.historyBySym[sym];
  }

  function ensureGreetingForCoin(sym, tf) {
    const hist = getHistoryForCurrentCoin(sym);
    if (hist.length === 0) {
      const tel = collectDeepCoinTelemetry();
      const scoreTxt = tel ? `Score **${tel.scoreLong}/100** • **${tel.actionVerdict}**` : 'Carregando leituras...';
      hist.push({
        id: 'welcome_' + Date.now(),
        role: 'assistant',
        rawText: `Estou conectado em tempo real ao gráfico de **${sym} (${String(tf || '15m').toUpperCase()})**.\n${scoreTxt}\n\nToque em um atalho abaixo ou pergunte qualquer coisa sobre **entrada, liquidez, armadilhas, comparação com BTC ou cálculo de lote**!`,
        plan: tel ? ((tel.inDecisionBox || tel.isExhausted) ? tel.viaB : tel.viaA) : null
      });
    }
  }

  function renderMessagesList() {
    const listEl = document.getElementById('eq-chat-messages');
    const hdrBadge = document.getElementById('eq-chat-ctx-pill');
    const modeBadge = document.getElementById('eq-chat-mode-badge');
    if (!listEl) return;

    const tel = collectDeepCoinTelemetry();
    const sym = tel?.symbol || window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || 'BTCUSDT';
    const tf = tel?.tf || window.__EQ_CHART_BRIDGE__?.getState?.()?.tf || '15m';
    state.activeSymbol = sym;
    state.activeTf = tf;

    ensureGreetingForCoin(sym, tf);

    if (hdrBadge) {
      hdrBadge.innerHTML = tel
        ? `<strong class="text-white">${sym}</strong> · <span class="text-[#38bdf8]">${tf.toUpperCase()}</span> · <span class="${tel.scoreLong >= 70 ? 'text-[#00d992]' : 'text-[#f5b700]'}">${tel.scoreLong}pts</span>`
        : `<strong class="text-white">${sym}</strong>`;
    }

    if (modeBadge) {
      const hasKey = Boolean(state.llmCfg.apiKey && state.llmCfg.apiKey.trim().length >= 12);
      modeBadge.textContent = hasKey ? `🔑 ${state.llmCfg.provider.toUpperCase()}` : '⚡ Quant Local';
      modeBadge.className = hasKey
        ? 'px-2 py-0.5 rounded-lg border text-[9.5px] font-bold bg-[#c084fc]/20 text-[#e9d5ff] border-[#c084fc]/50 cursor-pointer'
        : 'px-2 py-0.5 rounded-lg border text-[9.5px] font-bold bg-[#171e28] text-[#38bdf8] border-[#202938] hover:border-[#38bdf8]/50 cursor-pointer';
    }

    const hist = getHistoryForCurrentCoin(sym);
    state.lastPlansByMsgId.clear();

    listEl.innerHTML = hist.map((m) => {
      if (m.plan) state.lastPlansByMsgId.set(m.id, m.plan);
      if (m.role === 'user') {
        return `
          <div class="flex justify-end">
            <div class="max-w-[88%] rounded-2xl rounded-br-sm bg-[#38bdf8]/20 border border-[#38bdf8]/40 px-3 py-2 text-[11px] text-white leading-relaxed">
              ${escapeHtml(m.rawText)}
            </div>
          </div>
        `;
      }
      return `
        <div class="flex justify-start">
          <div class="w-full rounded-2xl rounded-bl-sm bg-[#171e28] border border-[#202938] p-2.5 text-[10.5px] text-[#edf2f7] leading-relaxed space-y-2 shadow">
            <div>${formatAiMarkdown(m.rawText)}</div>
            ${m.plan ? `
              <div class="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#202938]/90">
                <button type="button" data-chat-plot="${m.id}" class="flex-1 py-1 px-2 rounded-lg bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/40 text-[#00d992] font-bold text-[9.5px] transition">
                  📐 Plotar no Gráfico
                </button>
                <button type="button" data-chat-order="${m.id}" class="flex-1 py-1 px-2 rounded-lg bg-[#f5b700]/20 hover:bg-[#f5b700]/30 border border-[#f5b700]/45 text-[#f5b700] font-bold text-[9.5px] transition">
                  🚀 Copiar / Paper Bot
                </button>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('') + (state.busy ? `
      <div class="flex justify-start">
        <div class="rounded-2xl bg-[#171e28] border border-[#c084fc]/40 px-3 py-2 text-[10.5px] text-[#c084fc] animate-pulse">
          🤖 Cruzando fluxo, liquidez e estrutura de ${sym}...
        </div>
      </div>
    ` : '');

    listEl.scrollTop = listEl.scrollHeight;
  }

  async function handleUserQuestion(rawQuestion) {
    const q = String(rawQuestion || '').trim();
    if (!q || state.busy) return;

    extractCustomRiskParamsFromText(q);
    const tel = collectDeepCoinTelemetry();
    if (!tel) {
      window.__EQ_CHART_BRIDGE__?.toast?.('Aguarde o carregamento das velas da moeda.', 'err');
      return;
    }

    const hist = getHistoryForCurrentCoin(tel.symbol);
    hist.push({ id: 'u_' + Date.now(), role: 'user', rawText: q });
    state.busy = true;
    renderMessagesList();

    let finalReplyText = '';
    let planToAttach = (tel.inDecisionBox || tel.isExhausted || tel.longTrapDetected) ? tel.viaB : tel.viaA;

    // 1. Tenta LLM Generativo Real (se o usuário cadastrou API Key)
    const llmText = await callExternalLlmIfConfigured(q, tel, hist.slice(0, -1));
    if (llmText) {
      finalReplyText = llmText;
    } else {
      // 2. Cérebro Quantitativo Local Instantâneo
      await new Promise((r) => setTimeout(r, 120));
      const localOut = generateLocalIntelligentReply(q, tel);
      finalReplyText = localOut.text;
      if (localOut.plan) planToAttach = localOut.plan;
    }

    hist.push({
      id: 'a_' + Date.now(),
      role: 'assistant',
      rawText: finalReplyText,
      plan: planToAttach
    });

    state.busy = false;
    renderMessagesList();
  }

  function mountChatPanel() {
    const container = document.getElementById('side-panel-chat');
    if (!container || state.mounted) return;
    loadCapRisk();
    state.mounted = true;

    container.innerHTML = `
      <!-- Barra Superior do Copiloto -->
      <div class="shrink-0 px-3 py-2 bg-[#090c10] border-b border-[#202938] flex items-center justify-between gap-1.5">
        <div id="eq-chat-ctx-pill" class="text-[10.5px] truncate">Carregando...</div>
        <div class="flex items-center gap-1 shrink-0">
          <span id="eq-chat-mode-badge" title="Configurar Chave Gemini / OpenAI / Groq (Opcional)">⚡ Quant Local</span>
          <button id="eq-chat-clear-btn" type="button" title="Limpar conversa desta moeda" class="px-1.5 py-0.5 rounded bg-[#171e28] text-[#7c8b9e] hover:text-white text-[10px]">🗑️</button>
        </div>
      </div>

      <!-- Gaveta Opcional de API Key (Gemini / OpenAI / Groq) -->
      <div id="eq-chat-cfg-drawer" class="hidden shrink-0 p-2.5 bg-[#171e28] border-b border-[#c084fc]/40 space-y-2 text-[10px]">
        <div class="flex items-center justify-between">
          <strong class="text-[#c084fc]">🔑 Conectar LLM Generativo (Opcional)</strong>
          <button id="eq-chat-cfg-close" type="button" class="text-[#7c8b9e] hover:text-white">✕</button>
        </div>
        <p class="text-[#7c8b9e] leading-snug">
          Sem chave, o <strong class="text-white">Cérebro Quant Local</strong> responde na hora grátis. Se colar sua chave (salva só no seu aparelho), o chat usa IA generativa lendo 100% do gráfico ao vivo:
        </p>
        <div class="grid grid-cols-3 gap-1">
          <select id="eq-llm-provider" class="col-span-1 bg-[#090c10] border border-[#202938] rounded-lg px-1.5 py-1 text-white outline-none">
            <option value="gemini" ${state.llmCfg.provider === 'gemini' ? 'selected' : ''}>Gemini</option>
            <option value="openai" ${state.llmCfg.provider === 'openai' ? 'selected' : ''}>OpenAI</option>
            <option value="groq" ${state.llmCfg.provider === 'groq' ? 'selected' : ''}>Groq</option>
          </select>
          <input id="eq-llm-key" type="password" value="${escapeHtml(state.llmCfg.apiKey)}" placeholder="Cole a API Key (AIza... / sk-...)"
            class="col-span-2 bg-[#090c10] border border-[#202938] rounded-lg px-2 py-1 text-white outline-none select-text" />
        </div>
        <div class="flex justify-between gap-1.5">
          <button id="eq-llm-clear" type="button" class="px-2 py-1 rounded-lg bg-[#090c10] text-[#ff4d6d] border border-[#202938]">Usar Local</button>
          <button id="eq-llm-save" type="button" class="px-3 py-1 rounded-lg bg-[#c084fc] text-[#090c10] font-extrabold">Salvar Chave</button>
        </div>
      </div>

      <!-- Atalhos de Perguntas 1-Toque (iPhone Friendly) -->
      <div id="eq-chat-chips" class="shrink-0 px-2.5 py-1.5 bg-[#11161d] border-b border-[#202938] flex items-center gap-1.5 overflow-x-auto clean-scroll">
        ${QUICK_PROMPTS.map((p, idx) => `
          <button type="button" data-qchip="${idx}" class="shrink-0 px-2.5 py-1 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] hover:border-[#38bdf8]/50 text-[10px] text-[#edf2f7] font-semibold transition">
            ${p.label}
          </button>
        `).join('')}
      </div>

      <!-- Histórico de Mensagens -->
      <div id="eq-chat-messages" class="flex-1 min-h-0 overflow-y-auto clean-scroll p-2.5 space-y-2.5 select-text"></div>

      <!-- Campo de Pergunta Livre (text-[16px] no mobile evita auto-zoom do Safari iOS!) -->
      <form id="eq-chat-form" class="shrink-0 p-2 bg-[#090c10] border-t border-[#202938] pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center gap-1.5">
        <input id="eq-chat-input" type="text" autocomplete="off" placeholder="Pergunte sobre entrada, liquidez, trap, lote..."
          class="flex-1 bg-[#11161d] border border-[#202938] focus:border-[#38bdf8] rounded-xl px-3 py-2 text-[16px] sm:text-xs text-white outline-none select-text" />
        <button type="submit" class="shrink-0 px-3 py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-xs shadow">
          Enviar
        </button>
      </form>
    `;

    // Eventos do Chat
    document.getElementById('eq-chat-mode-badge')?.addEventListener('click', () => {
      document.getElementById('eq-chat-cfg-drawer')?.classList.toggle('hidden');
    });
    document.getElementById('eq-chat-cfg-close')?.addEventListener('click', () => {
      document.getElementById('eq-chat-cfg-drawer')?.classList.add('hidden');
    });
    document.getElementById('eq-llm-save')?.addEventListener('click', () => {
      const provider = document.getElementById('eq-llm-provider')?.value || 'gemini';
      const apiKey = document.getElementById('eq-llm-key')?.value || '';
      saveLlmConfig({ provider, apiKey: apiKey.trim() });
      document.getElementById('eq-chat-cfg-drawer')?.classList.add('hidden');
      renderMessagesList();
      window.__EQ_CHART_BRIDGE__?.toast?.(apiKey.trim() ? `🔑 Modo ${provider.toUpperCase()} ativado!` : '⚡ Modo Quant Local ativo!', 'ok');
    });
    document.getElementById('eq-llm-clear')?.addEventListener('click', () => {
      const inp = document.getElementById('eq-llm-key');
      if (inp) inp.value = '';
      saveLlmConfig({ apiKey: '' });
      document.getElementById('eq-chat-cfg-drawer')?.classList.add('hidden');
      renderMessagesList();
      window.__EQ_CHART_BRIDGE__?.toast?.('⚡ Voltando para o Cérebro Quant Local.', 'info');
    });

    document.getElementById('eq-chat-clear-btn')?.addEventListener('click', () => {
      if (state.activeSymbol) state.historyBySym[state.activeSymbol] = [];
      renderMessagesList();
    });

    document.getElementById('eq-chat-chips')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-qchip]');
      if (!btn) return;
      const item = QUICK_PROMPTS[Number(btn.getAttribute('data-qchip'))];
      if (item) handleUserQuestion(item.q);
    });

    document.getElementById('eq-chat-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = document.getElementById('eq-chat-input');
      if (!inp || !inp.value.trim()) return;
      const val = inp.value;
      inp.value = '';
      handleUserQuestion(val);
    });

    document.getElementById('eq-chat-messages')?.addEventListener('click', (ev) => {
      const plotBtn = ev.target.closest('[data-chat-plot]');
      if (plotBtn) {
        const plan = state.lastPlansByMsgId.get(plotBtn.getAttribute('data-chat-plot'));
        if (plan) {
          window.__EQ_CHART_BRIDGE__?.plotCustomPlan?.(plan);
          window.__EQ_CHART_BRIDGE__?.toast?.(`📐 Níveis (${plan.label}) plotados no gráfico!`, 'ok');
        }
        return;
      }

      const ordBtn = ev.target.closest('[data-chat-order]');
      if (ordBtn) {
        const plan = state.lastPlansByMsgId.get(ordBtn.getAttribute('data-chat-order'));
        if (plan) {
          const sym = state.activeSymbol || 'BTCUSDT';
          const tf = state.activeTf || '15m';
          const payload = {
            symbol: sym,
            tf,
            side: plan.side,
            entry: Number(fmtPrice(plan.entry)),
            stop: Number(fmtPrice(plan.stop)),
            liq1: Number(fmtPrice(plan.liq1)),
            liq2: Number(fmtPrice(plan.liq2)),
            target: Number(fmtPrice(plan.target)),
            qty: Number(plan.qty),
            ts: Date.now()
          };
          try { localStorage.setItem('eq5_pending_4d_order', JSON.stringify(payload)); } catch (_) {}
          const txt = `🚀 ORDEM COPILOTO — ${sym} (${plan.side} · ${tf.toUpperCase()})\nLote Exato (Q): ${plan.qty}\nEntrada: $${fmtPrice(plan.entry)} | Stop: $${fmtPrice(plan.stop)}\n🛡️ Liq 1 (BE): $${fmtPrice(plan.liq1)} | 🌊 Surf: $${fmtPrice(plan.target)}`;
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(txt).catch(() => {});
          }
          window.__EQ_CHART_BRIDGE__?.toast?.(`🚀 Ordem de ${sym} copiada e enviada à Ponte do Paper Bot!`, 'ok');
        }
      }
    });

    window.addEventListener('eq:chart-context-updated', () => {
      renderMessagesList();
    });

    renderMessagesList();
  }

  function openChatAndAsk(optionalQuestion) {
    if (!state.mounted) mountChatPanel();
    renderMessagesList();
    if (optionalQuestion) handleUserQuestion(optionalQuestion);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(mountChatPanel, 180));
    } else {
      setTimeout(mountChatPanel, 180);
    }
  }

  return {
    VERSION: '1.0.0',
    mountChatPanel,
    openChatAndAsk,
    collectDeepCoinTelemetry
  };
});

/**
 * ENCRYPTOS QUANT v5 — MOTOR BIDIRECIONAL ANTI-MANADA & CAÇADOR DE ARMADILHAS (5 PILARES REAIS)
 * Arquivo Oficial: js/strategy/institutional-trap-engine.js (v1.0.0)
 * Global / Node:   window.EncryptosTrapEngine | require('../js/strategy/institutional-trap-engine.js')
 * Padrão UMD / IIFE Zero-Build • 100% Safari iOS Safe • Compatível c/ Browser, Node.js 20 & VM Sandbox
 *
 * O que este módulo resolve (substituindo os 12 filtros atrasados por 5 Pilares de Microestrutura):
 *  1. IDENTIFICAÇÃO SIMÉTRICA DE ARMADILHAS INSTITUCIONAIS (ZERO ATRASO DE EMAs / MEDIANA 20):
 *     - 🧲 SHORT_TRAP ➔ ENTRAR LONG: Varejo preso vendido (LSR <= 1.08 ou caindo forte + Funding <= 0)
 *       ou piscina de stops abaixo do suporte varrida por agulhada (Spring / Sweep & Reclaim) com
 *       absorção HFT + OI entrando/segurando e retomada na vela fechada — SEM esperar EMA9 > EMA21.
 *     - 🩸 LONG_TRAP ➔ ENTRAR SHORT: Varejo eufórico comprado (LSR >= 1.80 + Funding alto ou esticado
 *       acima de +4.2% da EMA29) testando topo duplo (EQH) ou falso rompimento de LTB/Caixa (UTAD /
 *       Failed Breakout) com rejeição superior e OI parando/caindo — SEM esperar cruzamento atrasado.
 *  2. OS 5 PILARES ESSENCIAIS DA MICROESTRUTURA (ELIMINANDO RUÍDO E REDUNDÂNCIA):
 *     - P1 · Combustível & Maioria Presa (LSR + ΔLSR + Funding Rate + Piscinas de Liquidação 10x–50x)
 *     - P2 · Dinheiro Novo vs. Desmonte (OI 5m/4h — distingue abertura real de Short Covering vazio)
 *     - P3 · Bote Institucional & Absorção (Agulhada Sweep/UTAD + HFT TPS + Pavio + Deslocamento)
 *     - P4 · Força Relativa & Regime BTC (EXP_BTC MTF / HL vs BTC + Imunidade Dinâmica G5)
 *     - P5 · Corredor de Liquidez Livre (Espaço >= 1.25R pós-0,15% até próxima parede/piscina)
 *  3. INTEGRAÇÃO NATIVA COM Passo 1 (adaptive-leverage-risk.js) & Passo 3 (telegram-top3-notifier):
 *     Calcula o plano completo (Entrada, Stop Anti-Violino, Alavancagem Personalizada 2x–12x,
 *     Gatilho 0x0 unificado em Spot/ATR e Alvos nas Piscinas) e acopla hooks em BacktestEngine.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosTrapEngine = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosTrapEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST_PCT = 0.15;

  var NO_SURF_SYMBOLS = {
    BTCUSDT: 1, ETHUSDT: 1, XAUTUSDT: 1, PAXGUSDT: 1, USDCUSDT: 1,
    FDUSDUSDT: 1, BUSDUSDT: 1, TUSDUSDT: 1, USDPUSDT: 1, DAIUSDT: 1,
    EURUSDT: 1, BTCDOMUSDT: 1, DEFIUSDT: 1, ALLUSDT: 1, BTCDOM: 1
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS & RESOLUÇÃO DE DEPENDÊNCIAS (BROWSER + NODE + VM)
   * ========================================================================= */
  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (v === null || v === undefined || v === '') return d;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function getAdaptiveRiskApi() {
    if (root && root.EncryptosAdaptiveRisk) return root.EncryptosAdaptiveRisk;
    if (typeof require === 'function') {
      try { return require('./adaptive-leverage-risk.js'); } catch (_) {}
    }
    return null;
  }

  function calcEmaSeries(arr, period) {
    var n = Array.isArray(arr) ? arr.length : 0;
    var out = new Array(n).fill(0);
    if (!n) return out;
    var k = 2 / (period + 1);
    var prev = num(arr[0], 0);
    out[0] = prev;
    for (var i = 1; i < n; i++) {
      var v = num(arr[i], prev);
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function calcAtr14Causal(candles, endIdx) {
    if (!Array.isArray(candles) || candles.length < 3) return 0;
    var last = Math.min(candles.length - 1, Math.max(1, endIdx === undefined ? candles.length - 1 : endIdx));
    var atr = Math.max(1e-12, num(candles[0].high, 0) - num(candles[0].low, 0));
    for (var i = 1; i <= last; i++) {
      var c = candles[i], pc = num(candles[i - 1].close, c.open);
      var tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      atr = i < 14 ? ((atr * i + tr) / (i + 1)) : ((atr * 13 + tr) / 14);
    }
    return atr;
  }

  function readEffectiveOiTrend(coinEas) {
    if (!coinEas || typeof coinEas !== 'object') return 0;
    var oi5 = coinEas['oi_trend:5m'] !== undefined && coinEas['oi_trend:5m'] !== null
      ? num(coinEas['oi_trend:5m'], null)
      : num(coinEas.oi_trend, null);
    if (oi5 !== null && oi5 !== 0) return oi5;
    var oi15 = coinEas['oi_trend:15m'] !== undefined ? num(coinEas['oi_trend:15m'], null) : null;
    if (oi15 !== null && oi15 !== 0) return oi15;
    return Number((num(coinEas['oi_trend:4h'], 0) * 0.22).toFixed(2));
  }

  function extractHftSpeed(coinEas, candles, endIdx) {
    var c = coinEas || {};
    var trMin1 = num(c['trades_minute:1m'], 0);
    var trMin5 = num(c['trades_minute:5m'], 0);
    var trMin30 = num(c['trades_minute:30m'], 0);
    var trades1D = num(c['trades:1D'], 0);

    var tps1Raw = num(c['trades_second:1m'] != null ? c['trades_second:1m'] : c.trades_second, 0);
    var tps5Raw = num(c['trades_second:5m'], 0);
    var tps30Raw = num(c['trades_second:30m'], 0);

    var tps1 = tps1Raw > 0 ? tps1Raw : (trMin1 > 0 ? trMin1 / 60 : 0);
    var tps5 = tps5Raw > 0 ? tps5Raw : (trMin5 > 0 ? trMin5 / 60 : tps1);
    var tps30 = tps30Raw > 0 ? tps30Raw : (trMin30 > 0 ? trMin30 / 60 : 0);
    var tps1dAvg = trades1D > 0 ? (trades1D / 86400) : 0;

    var refs = [tps30, tps1dAvg, tps5].filter(function (x) { return Number.isFinite(x) && x > 0; });
    var calmBase = Math.max(0.25, refs.length ? Math.min.apply(null, refs) : (tps1 || 1));
    var easRatio = Math.max(num(c.__tpsRatio, 0), Math.max(tps1, tps5 * 0.92) / calmBase);

    var candleRatio = 1.0;
    if (Array.isArray(candles) && candles.length >= 8) {
      var idx = Math.min(candles.length - 1, Math.max(4, endIdx === undefined ? candles.length - 2 : endIdx));
      var w = candles.slice(Math.max(0, idx - 10), idx);
      var avgTrd = w.length ? (w.reduce(function (s, x) { return s + num(x.trades, 1); }, 0) / w.length) : 1;
      var curTrd = num(candles[idx].trades, avgTrd);
      candleRatio = curTrd / Math.max(1, avgTrd);
    }

    var maxTl = Math.max(
      num(c['trades_level:1m'], 0),
      num(c['trades_level:5m'], 0),
      num(c['trades_level:15m'], 0),
      num(c['trades_level:1h'], 0)
    );

    return {
      trMin1: Math.round(trMin1 > 0 ? trMin1 : tps1 * 60),
      tps1: Number(tps1.toFixed(1)),
      tpsRatio: Number(Math.max(easRatio, candleRatio).toFixed(2)),
      maxTl: maxTl
    };
  }

  /* =========================================================================
   * 2. DETECTOR CAUSAL DE ESTRUTURA DE TRAP NA VELA FECHADA (SEM ATRASO DE EMA)
   *    Identifica:
   *     - SHORT TRAP (Spring / Box Sweep & Reclaim / Stop Hunt Abaixo) -> LONG
   *     - LONG TRAP  (UTAD / Failed Breakout / Stop Hunt Acima)     -> SHORT
   * ========================================================================= */
  function detectCandleTrapEvents(candles, idx, atrAbs) {
    if (!Array.isArray(candles) || idx < 6 || idx >= candles.length) {
      return {
        shortTrapSweep: false,
        shortTrapReclaim: false,
        longTrapUtad: false,
        longTrapFailedBreak: false,
        boxLow: 0,
        boxHigh: 0,
        swingLow16: 0,
        swingHigh16: 0,
        lowerWickPct: 0,
        upperWickPct: 0,
        bodyRatio: 0,
        closePos: 0.5,
        distEma29Pct: 0,
        ema21: 0,
        ema29: 0,
        closedBar: null
      };
    }

    var bar = candles[idx];
    var prevBar = candles[idx - 1];
    var atr = Math.max(1e-12, atrAbs || (bar.close * 0.012));
    var span = Math.max(1e-12, bar.high - bar.low);
    var body = Math.abs(bar.close - bar.open);
    var bodyRatio = body / span;
    var closePos = (bar.close - bar.low) / span;
    var upperWickPct = ((bar.high - Math.max(bar.open, bar.close)) / span) * 100;
    var lowerWickPct = ((Math.min(bar.open, bar.close) - bar.low) / span) * 100;

    var w8 = candles.slice(Math.max(0, idx - 8), idx);
    var w16 = candles.slice(Math.max(0, idx - 16), idx);
    var boxLow = w8.length ? Math.min.apply(null, w8.map(function (b) { return b.low; })) : bar.low;
    var boxHigh = w8.length ? Math.max.apply(null, w8.map(function (b) { return b.high; })) : bar.high;
    var swingLow16 = w16.length ? Math.min.apply(null, w16.map(function (b) { return b.low; })) : boxLow;
    var swingHigh16 = w16.length ? Math.max.apply(null, w16.map(function (b) { return b.high; })) : boxHigh;

    var closesSlice = candles.slice(Math.max(0, idx - 45), idx + 1).map(function (b) { return b.close; });
    var ema21Arr = calcEmaSeries(closesSlice, 21);
    var ema29Arr = calcEmaSeries(closesSlice, 29);
    var ema21 = ema21Arr[ema21Arr.length - 1] || bar.close;
    var ema29 = ema29Arr[ema29Arr.length - 1] || bar.close;
    var distEma29Pct = ema29 > 0 ? Number((((bar.close - ema29) / ema29) * 100).toFixed(2)) : 0;

    var minLow2 = Math.min(bar.low, prevBar.low);
    var maxHigh2 = Math.max(bar.high, prevBar.high);

    // 1. SHORT TRAP -> LONG:
    //    Agulhada furou suporte de 8v/16v (acionando robôs vendedores de rompimento e stops de Longs)
    //    e fechou retomando acima do suporte com absorção (pavio inferior >= 24% ou vela verde cheia)
    var sweptSupport = minLow2 < boxLow * 0.9994 || minLow2 < swingLow16 * 0.9996;
    var reclaimedSupport = bar.close > boxLow * 1.0002 && (bar.close - boxLow) <= atr * 1.85;
    var shortTrapSweep = Boolean(
      sweptSupport &&
      reclaimedSupport &&
      bar.close > bar.open &&
      upperWickPct <= 42 &&
      (lowerWickPct >= 24 || (prevBar.low < boxLow && bodyRatio >= 0.45 && closePos >= 0.56))
    );

    //    Caso 1B: Saída limpa de compressão com vendedores presos (Short Squeeze direto sem precisar esperar EMA9>EMA21)
    var boxWidthAtr = (boxHigh - boxLow) / atr;
    var shortTrapReclaim = Boolean(
      boxWidthAtr <= 3.2 &&
      bar.close > boxHigh &&
      bar.open <= boxHigh * 1.006 &&
      bar.close > bar.open &&
      bodyRatio >= 0.44 &&
      upperWickPct <= 40 &&
      (bar.close - boxHigh) <= atr * 2.10
    );

    // 2. LONG TRAP -> SHORT:
    //    Vela furou topo de 8v/16v (atraindo robôs compradores de breakout e euforia do varejo)
    //    e fechou perdendo o nível de volta com rejeição superior (UTAD / Failed Breakout)
    var piercedResistance = maxHigh2 > boxHigh * 1.0006 || maxHigh2 > swingHigh16 * 1.0004;
    var failedAbove = bar.close < boxHigh * 0.9998 && (boxHigh - bar.close) <= atr * 1.85;
    var longTrapUtad = Boolean(
      piercedResistance &&
      failedAbove &&
      bar.close < bar.open &&
      lowerWickPct <= 42 &&
      (upperWickPct >= 24 || (prevBar.high > boxHigh && bodyRatio >= 0.45 && closePos <= 0.44))
    );

    //    Caso 2B: Perda limpa da base após distribuição no topo (Breakdown de Long Trap)
    var longTrapFailedBreak = Boolean(
      boxWidthAtr <= 3.2 &&
      bar.close < boxLow &&
      bar.open >= boxLow * 0.994 &&
      bar.close < bar.open &&
      bodyRatio >= 0.44 &&
      lowerWickPct <= 40 &&
      (boxLow - bar.close) <= atr * 2.10
    );

    return {
      shortTrapSweep: shortTrapSweep,
      shortTrapReclaim: shortTrapReclaim,
      longTrapUtad: longTrapUtad,
      longTrapFailedBreak: longTrapFailedBreak,
      boxLow: boxLow,
      boxHigh: boxHigh,
      swingLow16: swingLow16,
      swingHigh16: swingHigh16,
      lowerWickPct: Number(lowerWickPct.toFixed(1)),
      upperWickPct: Number(upperWickPct.toFixed(1)),
      bodyRatio: Number(bodyRatio.toFixed(2)),
      closePos: Number(closePos.toFixed(2)),
      distEma29Pct: distEma29Pct,
      ema21: ema21,
      ema29: ema29,
      closedBar: bar
    };
  }

  /* =========================================================================
   * 3. AVALIAÇÃO DOS 5 PILARES ESSENCIAIS (LONG & SHORT SIMÉTRICOS)
   *    Substitui os 12 agentes lentos por 5 pilares diretos de fluxo vs. manada
   * ========================================================================= */
  function evaluate5AntiHerdPillars(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var c = o.coinEas || {};
    var btcEas = o.btcEas || {};
    var f = o.feature || {};
    var liq = o.liqSnap || null;
    var trap = o.trapEvents || {};

    var oiEff = readEffectiveOiTrend(c);
    var oiTr4h = num(c['oi_trend:4h'], 0);
    var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : (c.lsr != null ? c.lsr : f.lsrNow), 1.35);
    var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
    var lsrTr4h = num(c['lsr_trend:4h'], 0);
    var funding = liq && Number.isFinite(liq.fundingRate) ? liq.fundingRate : num(o.fundingRate != null ? o.fundingRate : c.funding_rate, 0);

    var eb5 = c['exp_btc:5m'] != null ? num(c['exp_btc:5m'], 0) : num(f.expBtc, 0);
    var eb1h = c['exp_btc:1h'] != null ? num(c['exp_btc:1h'], eb5) : eb5;
    var exp5 = c['exp:5m'] != null ? num(c['exp:5m'], 0) : num(f.exp, 0);
    var rsi5 = num(c['rsi:5m'] != null ? c['rsi:5m'] : (c.rsi != null ? c.rsi : f.rsi), 50);

    var r15 = num(c['range_level:15m'], 0);
    var r1h = num(c['range_level:1h'], 0);
    var r4h = num(c['range_level:4h'], 0);
    var r5 = num(c['range_level:5m'], 0);
    var maxRng = Math.max(r5, r15, r1h, r4h, num(f.macroRangeLvl, 0), num(f.preMaxRangeLvl, 0));

    var hft = o.hft || { trMin1: 800, tpsRatio: 1.25, maxTl: 1 };
    var bar = trap.closedBar || f;
    var totVol = Math.max(1e-9, num(bar && bar.volume, 1));
    var buyVol = num(bar && bar.takerBuyVol, totVol * 0.5);
    var sellVol = Math.max(1e-9, totVol - buyVol);
    var closedTakerBull = buyVol / sellVol;
    var closedTakerBear = sellVol / Math.max(1e-9, buyVol);

    var pillars = [];
    var score = 0;

    if (side === 'LONG') {
      // PILAR 1: Combustível de Maioria Presa Vendida (Short Trap Fuel)
      var shortsTrapped = lsr5 <= 1.08 || lsrTr5 <= -0.35 || lsrTr4h <= -20 || funding <= -0.00005;
      var hasPoolAbove = Boolean(liq && liq.ok && liq.shortLiqPoolAbove && num(liq.shortLiqPoolAbove.usd, 0) >= 25000);
      var p1Ok = Boolean(shortsTrapped || hasPoolAbove || (maxRng >= 3 && lsr5 < 1.55));
      var p1Pts = shortsTrapped ? 22 : (hasPoolAbove ? 19 : (p1Ok ? 14 : 4));
      pillars.push({
        id: 'P1_FUEL',
        name: 'Maioria Presa (LSR/Pools)',
        ok: p1Ok,
        pts: p1Pts,
        detail: 'LSR ' + lsr5.toFixed(2) + ' (' + (lsrTr5 >= 0 ? '+' : '') + lsrTr5.toFixed(1) + ') · FR ' + (funding * 100).toFixed(3) + '%'
      });

      // PILAR 2: Dinheiro Novo Real vs. Mero Short Covering
      var isEmptyShortCover = exp5 > 1.0 && oiEff <= -1.2 && oiTr4h < 0;
      var p2Ok = Boolean(!isEmptyShortCover && (oiEff >= 0.25 || oiTr4h >= 12.0 || Boolean(f.newMoneyOiBull)));
      var p2Pts = oiEff >= 5.0 ? 22 : (oiEff >= 0.5 ? 18 : (p2Ok ? 14 : 3));
      pillars.push({
        id: 'P2_OI',
        name: 'Fluxo OI Institucional',
        ok: p2Ok,
        pts: p2Pts,
        detail: 'OI 5m ' + (oiEff >= 0 ? '+' : '') + oiEff.toFixed(2) + ' · 4h ' + (oiTr4h >= 0 ? '+' : '') + oiTr4h.toFixed(0)
      });

      // PILAR 3: Bote & Absorção na Vela Fechada (SEM exigir EMA9 > EMA21 ou Mediana 20!)
      var structureTrig = Boolean(trap.shortTrapSweep || trap.shortTrapReclaim || f.wyckoffSpringBull || f.boxSweepReclaimUp || f.rangeReleaseUp || f.wyckoffReaccumSweepLps);
      var hftAndFlow = (hft.tpsRatio >= 1.18 || hft.maxTl >= 1 || hft.trMin1 >= 700) && (closedTakerBull >= 1.04 || trap.shortTrapSweep);
      var notBlowoffTop = rsi5 <= 74 && funding < 0.00045 && trap.upperWickPct <= 42;
      var p3Ok = Boolean(structureTrig && hftAndFlow && notBlowoffTop);
      var p3Pts = (trap.shortTrapSweep ? 24 : (structureTrig ? 20 : 6)) + (hft.tpsRatio >= 1.8 ? 4 : 0);
      pillars.push({
        id: 'P3_TRAP_TRIGGER',
        name: 'Gatilho Anti-Trap (Vela)',
        ok: p3Ok,
        pts: Math.min(26, p3Pts),
        detail: (trap.shortTrapSweep ? 'Spring/Sweep' : (trap.shortTrapReclaim ? 'Saída Caixa' : 'Estrutura')) + ' · HFT ' + hft.tpsRatio.toFixed(2) + 'x · Taker ' + closedTakerBull.toFixed(2)
      });

      // PILAR 4: Desacoplamento / Força vs. BTC
      var riskApi = getAdaptiveRiskApi();
      var dec = riskApi
        ? riskApi.evaluateLiveBtcDecoupling({ symbol: sym, side: 'LONG', coinEas: c, btcEas: btcEas, feature: f })
        : { isDecoupled: eb5 > 0 || eb1h > 1.0, reason: 'eb_check' };
      var p4Ok = Boolean(eb5 > 0 || eb1h >= 1.5 || dec.isDecoupled);
      var p4Pts = dec.isDecoupled ? 16 : (p4Ok ? 12 : 2);
      pillars.push({
        id: 'P4_BTC_REL',
        name: 'Força vs. BTC',
        ok: p4Ok,
        pts: p4Pts,
        detail: 'EXP_BTC 5m ' + (eb5 >= 0 ? '+' : '') + eb5.toFixed(1) + ' · 1h ' + (eb1h >= 0 ? '+' : '') + eb1h.toFixed(1) + (dec.isDecoupled ? ' (G5)' : '')
      });

      // PILAR 5: Corredor Livre de Liquidez (>= 1.25R pós-0,15%)
      var corridorRR = 2.6;
      var corridorOk = true;
      if (liq && liq.ok && liq.nearestAskWall && liq.nearestAskWall.distPct > 0) {
        var estRisk = Math.max(0.9, num(o.stopDistPct, 1.5)) + ROUNDTRIP_COST_PCT;
        corridorRR = Number((Math.max(0, liq.nearestAskWall.distPct - ROUNDTRIP_COST_PCT) / estRisk).toFixed(2));
        var dominantAsk = num(liq.nearestAskWall.usd, 0) > Math.max(50000, num(liq.bidNearUsd, 0) * 0.65);
        if (corridorRR < 1.25 && dominantAsk) corridorOk = false;
      }
      var p5Pts = corridorOk ? (hasPoolAbove ? 14 : 11) : 0;
      pillars.push({
        id: 'P5_CORRIDOR',
        name: 'Corredor & Piscinas',
        ok: corridorOk,
        pts: p5Pts,
        detail: (liq && liq.ok ? ('Corredor ' + corridorRR.toFixed(2) + 'R') : 'Book Neutro') + (hasPoolAbove ? ' · 🧲 Pool Acima' : '')
      });

      score = pillars.reduce(function (s, p) { return s + p.pts; }, 0);
      var passedCount = pillars.filter(function (p) { return p.ok; }).length;
      var approved = Boolean(p1Ok && p2Ok && p3Ok && p4Ok && corridorOk && passedCount >= 5);

      return {
        side: 'LONG',
        trapType: trap.shortTrapSweep ? 'SHORT_TRAP' : (trap.shortTrapReclaim ? 'SHORT_TRAP_SQUEEZE' : 'NONE'),
        approved: approved,
        passedCount: passedCount,
        score: clamp(Math.round(score), 10, 99),
        pillars: pillars,
        vetoReason: approved ? null : (pillars.find(function (p) { return !p.ok; })?.id || 'pilares_insuficientes')
      };
    }

    // =========================================================================
    // SIMETRIA COMPLETA PARA SHORT: CAÇADOR DE LONG TRAP (UTAD / LONG FLUSH)
    // =========================================================================
    // PILAR 1: Maioria Presa Comprada no Topo (Long Trap Fuel)
    var longsCrowded = lsr5 >= 1.80 || (lsr5 >= 1.55 && lsrTr5 >= 0.45) || funding >= 0.00028 || trap.distEma29Pct >= 4.5;
    var hasPoolBelow = Boolean(liq && liq.ok && liq.longLiqPoolBelow && num(liq.longLiqPoolBelow.usd, 0) >= 25000);
    var p1ShortOk = Boolean(longsCrowded || hasPoolBelow);
    var p1ShortPts = longsCrowded ? 22 : (hasPoolBelow ? 19 : 4);
    pillars.push({
      id: 'P1_FUEL',
      name: 'Comprados Presos (LSR/Topo)',
      ok: p1ShortOk,
      pts: p1ShortPts,
      detail: 'LSR ' + lsr5.toFixed(2) + ' · ΔEMA29 +' + Math.max(0, trap.distEma29Pct).toFixed(1) + '% · FR ' + (funding * 100).toFixed(3) + '%'
    });

    // PILAR 2: Institucional Desmontando (OI Caindo) ou Shortando Topo (OI Subindo c/ Vela Vermelha)
    var oiBearFlow = oiEff <= -0.25 || oiTr4h <= -6.0 || (oiEff >= 0.40 && trap.longTrapUtad);
    var p2ShortOk = Boolean(oiBearFlow);
    var p2ShortPts = oiEff <= -3.0 ? 22 : (p2ShortOk ? 17 : 3);
    pillars.push({
      id: 'P2_OI',
      name: 'Fluxo OI Institucional',
      ok: p2ShortOk,
      pts: p2ShortPts,
      detail: 'OI 5m ' + (oiEff >= 0 ? '+' : '') + oiEff.toFixed(2) + ' · 4h ' + (oiTr4h >= 0 ? '+' : '') + oiTr4h.toFixed(0)
    });

    // PILAR 3: Rejeição UTAD / Failed Breakout na Vela Fechada (SEM esperar EMA9 < EMA21!)
    var shortStructTrig = Boolean(trap.longTrapUtad || trap.longTrapFailedBreak || f.wyckoffUtadBear || f.boxSweepRejectDown || f.rangeReleaseDown || f.wyckoffRedistSweepLpsy);
    var shortHftAndFlow = (hft.tpsRatio >= 1.18 || hft.maxTl >= 1 || hft.trMin1 >= 700) && (closedTakerBear >= 1.04 || trap.longTrapUtad);
    var notSoldBottom = rsi5 >= 25 && trap.lowerWickPct <= 42;
    var p3ShortOk = Boolean(shortStructTrig && shortHftAndFlow && notSoldBottom);
    var p3ShortPts = (trap.longTrapUtad ? 24 : (shortStructTrig ? 20 : 6)) + (hft.tpsRatio >= 1.8 ? 4 : 0);
    pillars.push({
      id: 'P3_TRAP_TRIGGER',
      name: 'Gatilho Long Trap (Vela)',
      ok: p3ShortOk,
      pts: Math.min(26, p3ShortPts),
      detail: (trap.longTrapUtad ? 'UTAD/Topo Falso' : (trap.longTrapFailedBreak ? 'Perda Caixa' : 'Estrutura')) + ' · HFT ' + hft.tpsRatio.toFixed(2) + 'x · Sell/Buy ' + closedTakerBear.toFixed(2)
    });

    // PILAR 4: Fraqueza Relativa contra o BTC
    var p4ShortOk = Boolean(eb5 < 0 || eb1h <= -1.2 || exp5 < 0);
    var p4ShortPts = (eb5 <= -2.0 && eb1h < 0) ? 16 : (p4ShortOk ? 12 : 2);
    pillars.push({
      id: 'P4_BTC_REL',
      name: 'Fraqueza vs. BTC',
      ok: p4ShortOk,
      pts: p4ShortPts,
      detail: 'EXP_BTC 5m ' + (eb5 >= 0 ? '+' : '') + eb5.toFixed(1) + ' · 1h ' + (eb1h >= 0 ? '+' : '') + eb1h.toFixed(1)
    });

    // PILAR 5: Corredor Livre Abaixo (>= 1.25R pós-0,15%)
    var shortCorridorRR = 2.6;
    var shortCorridorOk = true;
    if (liq && liq.ok && liq.nearestBidWall && liq.nearestBidWall.distPct > 0) {
      var estShortRisk = Math.max(0.9, num(o.stopDistPct, 1.5)) + ROUNDTRIP_COST_PCT;
      shortCorridorRR = Number((Math.max(0, liq.nearestBidWall.distPct - ROUNDTRIP_COST_PCT) / estShortRisk).toFixed(2));
      var dominantBid = num(liq.nearestBidWall.usd, 0) > Math.max(50000, num(liq.askNearUsd, 0) * 0.65);
      if (shortCorridorRR < 1.25 && dominantBid) shortCorridorOk = false;
    }
    var p5ShortPts = shortCorridorOk ? (hasPoolBelow ? 14 : 11) : 0;
    pillars.push({
      id: 'P5_CORRIDOR',
      name: 'Corredor & Pools Abaixo',
      ok: shortCorridorOk,
      pts: p5ShortPts,
      detail: (liq && liq.ok ? ('Corredor ' + shortCorridorRR.toFixed(2) + 'R') : 'Book Neutro') + (hasPoolBelow ? ' · 🩸 Pool Abaixo' : '')
    });

    score = pillars.reduce(function (s, p) { return s + p.pts; }, 0);
    var passedShortCnt = pillars.filter(function (p) { return p.ok; }).length;
    var approvedShort = Boolean(p1ShortOk && p2ShortOk && p3ShortOk && p4ShortOk && shortCorridorOk && passedShortCnt >= 5);

    return {
      side: 'SHORT',
      trapType: trap.longTrapUtad ? 'LONG_TRAP' : (trap.longTrapFailedBreak ? 'LONG_TRAP_FLUSH' : 'NONE'),
      approved: approvedShort,
      passedCount: passedShortCnt,
      score: clamp(Math.round(score), 10, 99),
      pillars: pillars,
      vetoReason: approvedShort ? null : (pillars.find(function (p) { return !p.ok; })?.id || 'pilares_short_insuficientes')
    };
  }

  /* =========================================================================
   * 4. AVALIADOR BIDIRECIONAL COMPLETO (CANDLE FECHADO + ALAVANCAGEM PERSONALIZADA)
   * ========================================================================= */
  function evaluateBidirectionalTrapOpportunity(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    if (!sym || NO_SURF_SYMBOLS[sym]) {
      return { ok: false, approved: false, symbol: sym, side: null, vetoReason: 'major_excluida_surf' };
    }

    var sideMode = String(o.sideMode || 'BOTH').toUpperCase();
    var candles = Array.isArray(o.candles) ? o.candles : [];
    if (candles.length < 20) {
      return { ok: false, approved: false, symbol: sym, side: null, vetoReason: 'candles_insuficientes' };
    }

    // Usa sempre a última vela FECHADA confirmada (length - 2) para evitar falsos sinais intrabar de 3m!
    var closedIdx = o.barIdx !== undefined ? Number(o.barIdx) : (candles.length - 2);
    var closedBar = candles[closedIdx];
    var liveBar = candles[candles.length - 1];
    var entryPx = num(o.entryPrice, num(liveBar && liveBar.close, closedBar.close));
    var atrAbs = num(o.atr, 0) || calcAtr14Causal(candles, closedIdx);
    var hft = extractHftSpeed(o.coinEas, candles, closedIdx);
    var trapEvents = detectCandleTrapEvents(candles, closedIdx, atrAbs);

    // Trava de integridade: o preço atual não pode ter perdido o miolo da vela de gatilho
    var closedMid = (closedBar.open + closedBar.close) * 0.5;
    var longIntact = entryPx >= closedMid * 0.9985;
    var shortIntact = entryPx <= closedMid * 1.0015;

    var evalLong = sideMode !== 'SHORT_ONLY' && longIntact
      ? evaluate5AntiHerdPillars({
          symbol: sym, side: 'LONG', coinEas: o.coinEas, btcEas: o.btcEas,
          feature: o.feature, liqSnap: o.liqSnap, fundingRate: o.fundingRate,
          hft: hft, trapEvents: trapEvents
        })
      : null;

    var evalShort = sideMode !== 'LONG_ONLY' && shortIntact
      ? evaluate5AntiHerdPillars({
          symbol: sym, side: 'SHORT', coinEas: o.coinEas, btcEas: o.btcEas,
          feature: o.feature, liqSnap: o.liqSnap, fundingRate: o.fundingRate,
          hft: hft, trapEvents: trapEvents
        })
      : null;

    // Elege o lado vencedor (prioriza sinal aprovado com maior pontuação nos 5 Pilares)
    var chosen = null;
    if (evalLong && evalLong.approved && evalShort && evalShort.approved) {
      chosen = evalLong.score >= evalShort.score ? evalLong : evalShort;
    } else if (evalLong && evalLong.approved) {
      chosen = evalLong;
    } else if (evalShort && evalShort.approved) {
      chosen = evalShort;
    } else if (sideMode === 'SHORT_ONLY') {
      chosen = evalShort;
    } else if (sideMode === 'LONG_ONLY') {
      chosen = evalLong;
    } else {
      chosen = (evalShort && (!evalLong || evalShort.score > evalLong.score)) ? evalShort : evalLong;
    }

    if (!chosen) {
      return { ok: true, approved: false, symbol: sym, side: null, vetoReason: 'vela_perdeu_integracao_pos_fechamento' };
    }

    var riskApi = getAdaptiveRiskApi();
    var rawStop = chosen.side === 'LONG'
      ? Math.min(closedBar.low, trapEvents.boxLow || closedBar.low) - atrAbs * 0.22
      : Math.max(closedBar.high, trapEvents.boxHigh || closedBar.high) + atrAbs * 0.22;

    var plan = riskApi
      ? riskApi.computePersonalizedTradePlan({
          symbol: sym,
          side: chosen.side,
          tf: o.tf || '15m',
          entryPrice: entryPx,
          rawStopPrice: rawStop,
          atr: atrAbs,
          candles: candles,
          feature: o.feature,
          coinEas: o.coinEas,
          btcEas: o.btcEas,
          btcRegime: o.btcRegime,
          liqSnap: o.liqSnap,
          isBinanceAlpha: o.isBinanceAlpha,
          isPerpOnly: o.isPerpOnly,
          trapType: chosen.trapType,
          setupBucket: chosen.side === 'SHORT' ? 'LONG_TRAP_SHORT' : 'SHORT_TRAP_LONG',
          score: chosen.score,
          mlProb: o.mlProb,
          capitalUsd: o.capitalUsd,
          riskPerTradePct: o.riskPerTradePct,
          userMaxLev: o.userMaxLev,
          beTriggerInput: o.beTriggerInput,
          partialTriggerRoePct: o.partialTriggerRoePct
        })
      : null;

    var finalApproved = Boolean(chosen.approved && (!plan || plan.feasible));
    var finalVeto = !chosen.approved
      ? chosen.vetoReason
      : (plan && !plan.feasible ? plan.vetoReason : null);

    return {
      ok: true,
      approved: finalApproved,
      symbol: sym,
      side: chosen.side,
      trapType: chosen.trapType,
      score: chosen.score,
      passedPillars: chosen.passedCount,
      pillars: chosen.pillars,
      vetoReason: finalVeto,
      closedBarTime: closedBar.time,
      hft: hft,
      trapEvents: trapEvents,
      plan: plan && plan.feasible ? plan : null,
      longEval: evalLong,
      shortEval: evalShort
    };
  }

  /* =========================================================================
   * 5. TRIAGEM RÁPIDA BIDIRECIONAL P/ O BOT DA NUVEM (NÃO BLOQUEIA SHORT TRAPS!)
   * ========================================================================= */
  function screenBidirectionalTrapCandidates(stdCoins, opts) {
    var o = opts || {};
    var sideMode = String(o.sideMode || 'BOTH').toUpperCase();
    var watching = o.watchingMap || {};
    var out = [];

    for (var rawSym in stdCoins) {
      if (!Object.prototype.hasOwnProperty.call(stdCoins, rawSym)) continue;
      var sym = normSym(rawSym);
      if (!sym || NO_SURF_SYMBOLS[sym] || watching[sym]) continue;
      var c = stdCoins[rawSym];
      if (!c || typeof c !== 'object') continue;
      var px = num(c['price:1m'] != null ? c['price:1m'] : c.price, 0);
      if (px <= 0) continue;

      var hft = extractHftSpeed(c, null, 0);
      if (hft.trMin1 > 0 && hft.trMin1 < 180 && hft.tpsRatio < 1.35 && hft.maxTl < 1) continue;

      var oiEff = readEffectiveOiTrend(c);
      var oiTr4h = num(c['oi_trend:4h'], 0);
      var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : c.lsr, 1.35);
      var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
      var eb5 = num(c['exp_btc:5m'], 0);
      var eb1h = num(c['exp_btc:1h'], eb5);
      var rsi5 = num(c['rsi:5m'] != null ? c['rsi:5m'] : c.rsi, 50);
      var maxRng = Math.max(num(c['range_level:5m'], 0), num(c['range_level:15m'], 0), num(c['range_level:1h'], 0), num(c['range_level:4h'], 0));

      var candidateSide = null;
      var priority = 0;

      // Rota LONG (Short Trap / Acumulação R3-R5 / Desacoplada)
      if (sideMode !== 'SHORT_ONLY' && rsi5 <= 75) {
        var longTrapFuel = lsr5 <= 1.15 || lsrTr5 <= -0.35 || maxRng >= 3;
        var longFlowAlive = (oiEff >= 0.25 || oiTr4h >= 12) && (eb5 > 0 || eb1h >= 1.2 || maxRng >= 4);
        if (longTrapFuel && longFlowAlive) {
          candidateSide = 'LONG';
          priority = 50 + (lsr5 <= 0.95 ? 16 : 8) + Math.min(18, Math.max(0, oiEff)) + (maxRng >= 3 ? 10 : 0) + Math.min(12, hft.tpsRatio * 3);
        }
      }

      // Rota SHORT (Long Trap / UTAD Topo / Varejo Preso Comprado) — antes descartada na porta!
      if (sideMode !== 'LONG_ONLY' && rsi5 >= 25) {
        var shortTrapFuel = lsr5 >= 1.75 || (lsr5 >= 1.50 && lsrTr5 >= 0.40) || rsi5 >= 72;
        var shortFlowAlive = (oiEff <= -0.25 || oiTr4h <= -6 || (eb5 < 0 && eb1h <= 0));
        if (shortTrapFuel && shortFlowAlive) {
          var shortPrio = 50 + (lsr5 >= 2.10 ? 18 : 10) + Math.min(18, Math.abs(Math.min(0, oiEff))) + (eb5 < 0 ? 10 : 0) + Math.min(12, hft.tpsRatio * 3);
          if (!candidateSide || shortPrio > priority) {
            candidateSide = 'SHORT';
            priority = shortPrio;
          }
        }
      }

      if (candidateSide) {
        out.push({
          symbol: sym,
          preferredSide: candidateSide,
          priority: Math.round(priority),
          hft: hft,
          oiEff: oiEff,
          lsr5: lsr5,
          eb5: eb5,
          rsi5: rsi5
        });
      }
    }

    out.sort(function (a, b) { return b.priority - a.priority; });
    return out.slice(0, Math.max(6, num(o.limit, 12)));
  }

  /* =========================================================================
   * 6. ACOPLAMENTO ADITIVO EM window.EncryptosBacktestEngine
   * ========================================================================= */
  function hookIntoEngine(engTarget) {
    var eng = engTarget || (root && root.EncryptosBacktestEngine);
    if (!eng || eng.__trapEngineHooked) return Boolean(eng && eng.__trapEngineHooked);
    eng.__trapEngineHooked = true;
    eng.evaluateBidirectionalTrapOpportunity = evaluateBidirectionalTrapOpportunity;
    eng.detectCandleTrapEvents = detectCandleTrapEvents;
    eng.evaluate5AntiHerdPillars = evaluate5AntiHerdPillars;
    return true;
  }

  if (root && root.EncryptosBacktestEngine) {
    try { hookIntoEngine(root.EncryptosBacktestEngine); } catch (_) {}
  } else if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', function () {
      try { hookIntoEngine(root && root.EncryptosBacktestEngine); } catch (_) {}
    });
  }

  return {
    VERSION: VERSION,
    NO_SURF_SYMBOLS: NO_SURF_SYMBOLS,
    normSym: normSym,
    detectCandleTrapEvents: detectCandleTrapEvents,
    evaluate5AntiHerdPillars: evaluate5AntiHerdPillars,
    evaluateBidirectionalTrapOpportunity: evaluateBidirectionalTrapOpportunity,
    screenBidirectionalTrapCandidates: screenBidirectionalTrapCandidates,
    hookIntoEngine: hookIntoEngine
  };
});

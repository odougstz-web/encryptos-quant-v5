/**
 * ENCRYPTOS SHARED AGENT CONSENSUS — js/ml/agent-consensus.js
 * Avaliador causal compartilhado pelos painéis e pelo treinador cloud.
 * As velas são cortadas no índice avaliado; nenhum candle futuro é usado no vetor.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosAgentConsensus = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function safeNum(v, dec = 2) {
    const n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(dec)) : null;
  }
  function clamp(v, lo = -1, hi = 1) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return n < lo ? lo : n > hi ? hi : Number(n.toFixed(4));
  }
  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }
  function isValidVec16(v) {
    return Array.isArray(v) && v.length === 16 && v.every((x) => Number.isFinite(Number(x)));
  }
  function fmtSigned(v, dec = 1, suffix = '%') {
    const n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return `${n >= 0 ? '+' : ''}${n.toFixed(dec)}${suffix}`;
  }
  function scalarLast(v) {
    if (Array.isArray(v)) {
      if (!v.length) return null;
      const last = v[v.length - 1];
      const n = Number(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function calcEma(vals, per) {
  const k = 2 / (per + 1);
  const out = new Array(vals.length);
  let e = vals[0] || 0;
  for (let i = 0; i < vals.length; i++) {
    e = i === 0 ? vals[i] : (vals[i] * k + e * (1 - k));
    out[i] = e;
  }
  return out;
}

function calcAtr(c, per = 14) {
  const out = new Array(c.length).fill(0);
  for (let i = 0; i < c.length; i++) {
    const tr = i === 0
      ? (c[i].high - c[i].low)
      : Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    out[i] = i < per ? tr : (out[i - 1] * (per - 1) + tr) / per;
  }
  return out;
}

function calcRsi(closes, per = 14) {
  const out = new Array(closes.length).fill(50);
  let ag = 0, al = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    ag = i <= per ? (ag * (i - 1) + g) / i : (ag * (per - 1) + g) / per;
    al = i <= per ? (al * (i - 1) + l) / i : (al * (per - 1) + l) / per;
    out[i] = 100 - 100 / (1 + (al === 0 ? 100 : ag / al));
  }
  return out;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function predictBrainProb(vec16, head) {
  if (!head || !Array.isArray(head.weights) || head.weights.length !== 16 || !isValidVec16(vec16)) return null;
  let z = Number(head.bias) || 0;
  for (let i = 0; i < 16; i++) z += (Number(vec16[i]) || 0) * (Number(head.weights[i]) || 0);
  return Math.round(sigmoid(z) * 100);
}

function evaluateCandle12Agents(candles, idx, btcCandles, opts = {}) {
  if (!Array.isArray(candles) || idx < 22 || idx >= candles.length) return null;
  const side = String(opts.side || 'LONG').toUpperCase();
  const isShort = side === 'SHORT';
  const cur = candles[idx];
  const closes = candles.slice(0, idx + 1).map((x) => x.close);
  const e9 = calcEma(closes, 9);
  const e21 = calcEma(closes, 21);
  const e29 = calcEma(closes, 29);
  const e50 = calcEma(closes, 50);
  const atrArr = calcAtr(candles.slice(0, idx + 1), 14);
  const rsiArr = calcRsi(closes, 14);

  const atr = Math.max(atrArr[idx], cur.close * 0.0025);
  const span = Math.max(cur.high - cur.low, cur.close * 0.0002);
  const bodyRatio = Math.abs(cur.close - cur.open) / span;
  const upperWickPct = ((cur.high - Math.max(cur.open, cur.close)) / span) * 100;
  const lowerWickPct = ((Math.min(cur.open, cur.close) - cur.low) / span) * 100;
  const closePos = (cur.close - cur.low) / span;

  // Caixa contínua curta pós-flush (10 velas imediatas anteriores, evitando caixa fantasma)
  const prev10 = candles.slice(Math.max(0, idx - 10), idx);
  const prev32 = candles.slice(Math.max(0, idx - 32), idx);
  const boxHigh = Math.max(...prev10.map((x) => x.high));
  const boxLow = Math.min(...prev10.map((x) => x.low));
  const max32 = Math.max(...prev32.map((x) => x.high));
  const min32 = Math.min(...prev32.map((x) => x.low));
  const span32 = Math.max(1e-9, max32 - min32);
  const compRatio = (boxHigh - boxLow) / span32;
  const rangeLvl = compRatio <= 0.26 ? 5 : compRatio <= 0.36 ? 4 : compRatio <= 0.48 ? 3 : 2;

  const distBaseAtr = isShort
    ? Math.max(0, (boxHigh - cur.close) / atr)
    : Math.max(0, (cur.close - boxLow) / atr);
  const distEma29Pct = ((cur.close - e29[idx]) / Math.max(1e-9, e29[idx])) * 100;

  // Mediana de trades/volume (imune a picos de flush antigo!)
  const medTrades = Math.max(1, median(prev10.map((x) => x.trades || 1)));
  const medVol = Math.max(1e-9, median(prev10.map((x) => x.volume || 1)));
  const tpsJump = cur.trades > 0 ? (cur.trades / medTrades) : (cur.volume / medVol);
  const volRatio = cur.volume / medVol;

  const takerBuyPct = (cur.takerBuyVol / Math.max(1e-9, cur.volume)) * 100;
  const takerSellPct = Math.max(0.1, 100 - takerBuyPct);
  const takerRatio = isShort ? (takerSellPct / Math.max(0.1, takerBuyPct)) : (takerBuyPct / takerSellPct);

  let sumD4 = 0, sumV4 = 0;
  for (let k = Math.max(0, idx - 3); k <= idx; k++) {
    sumD4 += (2 * candles[k].takerBuyVol - candles[k].volume);
    sumV4 += Math.max(1e-9, candles[k].volume);
  }
  const cvd4Pct = (sumD4 / Math.max(1e-9, sumV4)) * 100;

  // EXP USD e EXP BTC calculados diretamente dos candles (nunca zera em Perp-Only!)
  const expUsd = ((e9[idx] - e21[idx]) / Math.max(1e-9, e21[idx])) * 1000;
  let expBtc = expUsd;
  let btcSafe = true;
  if (Array.isArray(btcCandles) && btcCandles.length >= 25) {
    const btcMap = new Map(btcCandles.map((b) => [b.time, b]));
    let lastB = btcCandles[0].close;
    const ratioSeries = [];
    for (let k = 0; k <= idx; k++) {
      const bm = btcMap.get(candles[k].time);
      if (bm) lastB = bm.close;
      ratioSeries.push(candles[k].close / Math.max(1e-9, lastB));
    }
    const rf = calcEma(ratioSeries, 6);
    const rs = calcEma(ratioSeries, 18);
    expBtc = ((rf[idx] - rs[idx]) / Math.max(1e-9, rs[idx])) * 1000;
    const bCur = btcMap.get(cur.time);
    const bPrev = btcMap.get(candles[Math.max(0, idx - 4)].time);
    if (bCur && bPrev) {
      const btcRet4 = ((bCur.close - bPrev.close) / Math.max(1e-9, bPrev.close)) * 100;
      btcSafe = isShort ? (btcRet4 < 0.9 || expBtc < -2) : (btcRet4 > -0.9 || expBtc > 2);
    }
  }

  // Gatilhos gráficos de raiz (E1 Saída de Base, E3 Sweep/LTB, E2 Pullback Reload)
  const prevHigh4 = Math.max(...candles.slice(Math.max(0, idx - 5), idx).map((x) => x.high));
  const prevLow4 = Math.min(...candles.slice(Math.max(0, idx - 5), idx).map((x) => x.low));
  const sweepReclaim = !isShort
    ? (Math.min(cur.low, candles[idx - 1].low) < boxLow * 0.9992 && cur.close > boxLow && cur.close > cur.open)
    : (Math.max(cur.high, candles[idx - 1].high) > boxHigh * 1.0008 && cur.close < boxHigh && cur.close < cur.open);
  const boxBreakout = !isShort
    ? (rangeLvl >= 3 && cur.close > boxHigh && cur.open <= boxHigh * 1.006)
    : (rangeLvl >= 3 && cur.close < boxLow && cur.open >= boxLow * 0.994);
  const ltbBreak = !isShort
    ? (cur.close > prevHigh4 && cur.close > cur.open && cur.low <= e21[idx] * 1.015)
    : (cur.close < prevLow4 && cur.close < cur.open && cur.high >= e21[idx] * 0.985);
  const reloadPullback = !isShort
    ? (e21[idx] > e50[idx] && cur.low <= e21[idx] * 1.009 && cur.close >= e21[idx] && cur.close > cur.open)
    : (e21[idx] < e50[idx] && cur.high >= e21[idx] * 0.991 && cur.close <= e21[idx] && cur.close < cur.open);

  const triggerType = sweepReclaim
    ? 'E3_SWEEP_RECLAIM'
    : (boxBreakout ? 'E1_SAIDA_BASE' : (ltbBreak ? 'E3_ROMPIMENTO_LTB' : (reloadPullback ? 'E2_PULLBACK_RELOAD' : 'SEM_GATILHO')));
  const hasGraphTrigger = triggerType !== 'SEM_GATILHO';

  // Corredor livre contra topo/fundo macro (ignorando o micro-teto da própria caixa 10v!)
  const structRisk = Math.max(atr * 0.85, cur.close * 0.006, Math.min(atr * 2.2, Math.abs(cur.close - (isShort ? boxHigh : boxLow)) + atr * 0.15));
  const macroWall = isShort ? min32 : max32;
  const distMacroWall = isShort ? (cur.close - macroWall) : (macroWall - cur.close);
  const breakingMacroHigh = isShort ? (cur.close <= min32 * 1.002) : (cur.close >= max32 * 0.998);
  const corridorRR = breakingMacroHigh ? 3.2 : Number(Math.max(0.2, distMacroWall / Math.max(1e-9, structRisk)).toFixed(2));

  // Dados eAssets somente se for vela recente (evita look-ahead em velas antigas!)
  const isNearLive = Boolean(opts.isNearLive && opts.easSnap);
  const easOiTr = isNearLive ? scalarLast(opts.easSnap['oi_trend:5m'] ?? opts.easSnap['oi_trend:4h']) : null;
  const easLsrVal = isNearLive ? scalarLast(opts.easSnap['lsr:5m']) : null;
  const easLsrTr = isNearLive ? scalarLast(opts.easSnap['lsr_trend:5m']) : null;
  const easRngMax = isNearLive
    ? Math.max(
      scalarLast(opts.easSnap['range_level:5m']) || 0,
      scalarLast(opts.easSnap['range_level:15m']) || 0,
      scalarLast(opts.easSnap['range_level:1h']) || 0,
      scalarLast(opts.easSnap['range_level:4h']) || 0
    )
    : 0;
  const effRange = Math.max(rangeLvl, easRngMax);
  const rsi = rsiArr[idx];
  const emaScore = (cur.close > e9[idx] ? 2 : -2) + (e9[idx] > e21[idx] ? 2 : -2) + (e21[idx] > e50[idx] ? 2 : -2);

  // Vetor canônico vec16 (16 índices exatos da Seção 6.1)
  const dirSign = isShort ? -1 : 1;
  const oiNorm = easOiTr !== null
    ? clamp(Math.tanh((easOiTr * dirSign) / 2.5))
    : clamp((volRatio >= 1.15 && (cvd4Pct * dirSign) > 0) ? 0.65 : (takerRatio >= 1.06 ? 0.35 : -0.2));
  const lsrNorm = easLsrTr !== null
    ? clamp(Math.tanh((-easLsrTr * dirSign) / 3.0))
    : clamp((easLsrVal !== null && easLsrVal < 1.55) ? 0.55 : 0.25);
  const vec16 = [
    oiNorm,
    lsrNorm,
    clamp((effRange - 2) / 3),
    clamp(Math.tanh((tpsJump - 1.15) / 1.1)),
    clamp(Math.tanh((cvd4Pct * dirSign) / 14)),
    clamp(Math.tanh((expBtc * dirSign) / 6)),
    sweepReclaim ? 0.92 : (reloadPullback ? 0.65 : -0.15),
    boxBreakout ? 0.90 : (ltbBreak ? 0.65 : (effRange >= 3 ? 0.15 : -0.35)),
    clamp((isShort ? (1 - closePos) : closePos) * 1.4 - ((isShort ? lowerWickPct : upperWickPct) / 100) * 1.2),
    clamp(1 - distBaseAtr / 2.2),
    clamp(Math.tanh((expUsd * dirSign) / 8)),
    clamp((rsi >= 38 && rsi <= 68) ? 0.85 : (rsi > 74 || rsi < 26 ? -0.85 : 0.2)),
    btcSafe ? 0.85 : -0.55,
    clamp((corridorRR - 1.0) / 1.8),
    clamp(Math.tanh((volRatio - 1.0) / 1.1)),
    clamp((emaScore * dirSign) / 6)
  ];

  const mlProbWin = predictBrainProb(vec16, opts.mlBrain?.winModel);
  const mlProbMega = predictBrainProb(vec16, opts.mlBrain?.megaModel);

  // 12 Agentes Auditáveis (Separando Dado Ausente de Dado Negativo + Respeitando Raiz OUSDT/INITUSDT)
  const botMaxEma29 = Number(opts.botCfg?.maxDistEma29Pct) || 3.8;
  const botMinTaker = Number(opts.botCfg?.minTakerRatio) || 1.08;
  const botMinMl = Number(opts.botCfg?.mlMinProb) || 45;
  const rejectWickPct = isShort ? lowerWickPct : upperWickPct;
  const stretchedWickTrap = rejectWickPct > 45 && (distBaseAtr > 1.35 || (!isShort ? rsi >= 68 : rsi <= 32));
  const rootWickWarn = rejectWickPct > 45 && !stretchedWickTrap;

  const agents = [
    {
      id: 'A1', name: 'Base ATR',
      vote: distBaseAtr <= 1.25 ? 'OK' : (distBaseAtr <= 1.9 ? 'WARN' : 'VETO'),
      detail: `${distBaseAtr.toFixed(2)} ATR da base`
    },
    {
      id: 'A2', name: 'Compressão Caixa',
      vote: effRange >= 3 ? 'OK' : 'WARN',
      detail: `Range R${effRange}`
    },
    {
      id: 'A3', name: 'Gatilho Gráfico',
      vote: hasGraphTrigger ? 'OK' : 'VETO',
      detail: triggerType
    },
    {
      id: 'A4', name: 'Dist. EMA29',
      vote: Math.abs(distEma29Pct) <= botMaxEma29 ? 'OK' : (Math.abs(distEma29Pct) <= botMaxEma29 * 1.45 ? 'WARN' : 'VETO'),
      detail: `${fmtSigned(distEma29Pct, 2)} (teto ${botMaxEma29}%)`
    },
    {
      id: 'A5', name: 'RSI Anti-Topo',
      vote: (!isShort ? (rsi >= 36 && rsi <= 68) : (rsi >= 32 && rsi <= 64))
        ? 'OK'
        : ((!isShort ? rsi >= 75 : rsi <= 25) ? 'VETO' : 'WARN'),
      detail: `RSI ${rsi.toFixed(0)}`
    },
    {
      id: 'A6', name: 'Pavio Anti-Trap',
      vote: stretchedWickTrap ? 'VETO' : (rootWickWarn ? 'WARN' : 'OK'),
      detail: rootWickWarn
        ? `Pavio ${rejectWickPct.toFixed(0)}% na raiz (absorção)`
        : `Pavio ${rejectWickPct.toFixed(0)}% · Corpo ${(bodyRatio * 100).toFixed(0)}%`
    },
    {
      id: 'A7', name: 'OI Fluxo',
      vote: easOiTr === null ? 'WARN' : ((easOiTr * dirSign) >= 0.2 ? 'OK' : ((easOiTr * dirSign) <= -1.2 ? 'VETO' : 'WARN')),
      detail: easOiTr === null ? 'Sem OI histórico (proxy vol/cvd)' : `OI Trend ${fmtSigned(easOiTr, 2)}`
    },
    {
      id: 'A8', name: 'LSR / Squeeze',
      vote: easLsrVal === null ? 'WARN' : ((!isShort ? easLsrVal < 1.92 : easLsrVal > 1.25) ? 'OK' : 'VETO'),
      detail: easLsrVal === null ? 'Sem LSR histórico' : `LSR ${easLsrVal.toFixed(2)} (${fmtSigned(easLsrTr ?? 0, 1)})`
    },
    {
      id: 'A9', name: 'HFT / Mediana',
      vote: tpsJump >= 1.25 ? 'OK' : (tpsJump >= 0.95 ? 'WARN' : 'WARN'),
      detail: `${tpsJump.toFixed(2)}x vs mediana · Vol ${volRatio.toFixed(2)}x`
    },
    {
      id: 'A10', name: 'Taker / CVD',
      vote: takerRatio >= botMinTaker ? 'OK' : (takerRatio >= 0.96 ? 'WARN' : 'VETO'),
      detail: `Ratio ${takerRatio.toFixed(2)} · CVD4v ${fmtSigned(cvd4Pct, 1)}`
    },
    {
      id: 'A11', name: 'Corredor Macro',
      vote: corridorRR >= 1.25 ? 'OK' : (corridorRR >= 0.85 ? 'WARN' : 'VETO'),
      detail: `${corridorRR.toFixed(2)}R livre (macro 32v)`
    },
    {
      id: 'A12', name: 'Força BTC & ML',
      vote: (!btcSafe || (mlProbWin !== null && mlProbWin < Math.min(38, botMinMl)))
        ? 'VETO'
        : ((expBtc * dirSign) > 0 ? 'OK' : 'WARN'),
      detail: `EXP_BTC ${fmtSigned(expBtc, 1, '')} · ML ${mlProbWin !== null ? `${mlProbWin}%` : 'N/A'}`
    }
  ];

  const okCount = agents.filter((a) => a.vote === 'OK').length;
  const hardVetos = agents.filter((a) => a.vote === 'VETO').map((a) => `${a.id} ${a.name}: ${a.detail}`);
  const softWarns = agents.filter((a) => a.vote === 'WARN').map((a) => `${a.id} ${a.name}: ${a.detail}`);
  const score = Math.max(5, Math.min(99, Math.round((okCount / 12) * 86 + (hasGraphTrigger ? 10 : 0) - hardVetos.length * 10 + (mlProbWin ? (mlProbWin - 50) * 0.2 : 0))));
  const verdict = hardVetos.length === 0 && okCount >= 7
    ? 'ENTRARIA'
    : (hardVetos.length <= 1 && okCount >= 6 ? 'OBSERVAR' : 'VETADO');

  return {
    score,
    okCount,
    vetoCount: hardVetos.length,
    warnCount: softWarns.length,
    verdict,
    triggerType,
    agents,
    hardVetos,
    softWarns,
    vec16,
    mlProbWin,
    mlProbMega,
    metrics: {
      timeSec: cur.time,
      entryPrice: cur.close,
      distBaseAtr: safeNum(distBaseAtr, 2),
      distEma29Pct: safeNum(distEma29Pct, 2),
      rangeLvl: effRange,
      rsi: safeNum(rsi, 1),
      rejectWickPct: safeNum(rejectWickPct, 1),
      tpsJump: safeNum(tpsJump, 2),
      volRatio: safeNum(volRatio, 2),
      takerRatio: safeNum(takerRatio, 2),
      cvd4Pct: safeNum(cvd4Pct, 1),
      expUsd: safeNum(expUsd, 1),
      expBtc: safeNum(expBtc, 1),
      corridorRR
    }
  };
}

  function strategyBucketFromAudit(audit) {
    const trigger = String(audit?.triggerType || '').toUpperCase();
    if (trigger.startsWith('E1_')) return 'E1_WAVE_START';
    if (trigger.startsWith('E2_')) return 'E2_PULLBACK';
    if (trigger.startsWith('E3_')) return 'E3_NEW_OPPORTUNITY';
    return null;
  }

  function compactAgentEvidence(audit) {
    if (!audit || typeof audit !== 'object') return null;
    const sourceVotes = Array.isArray(audit.agents) ? audit.agents : (Array.isArray(audit.votes) ? audit.votes : []);
    if (!sourceVotes.length) return null;
    const votes = sourceVotes.slice(0, 12).map((agent) => {
      const observed = String(agent.detail ?? agent.observed ?? '').slice(0, 180);
      const explicitlyUnavailable = /sem\s+(oi|lsr|hist[oó]rico|dados)|n\/a|indispon[ií]vel/i.test(observed);
      const vote = ['OK', 'WARN', 'VETO'].includes(String(agent.vote).toUpperCase())
        ? String(agent.vote).toUpperCase()
        : 'WARN';
      return {
        id: String(agent.id || ''),
        vote,
        available: agent.available !== false && !explicitlyUnavailable,
        observed
      };
    }).filter((agent) => /^A(?:[1-9]|1[0-2])$/.test(agent.id));
    if (!votes.length) return null;
    return {
      schema: 'encryptos.ml.agent-evidence.v1',
      version: '1.0.0',
      score: Number.isFinite(Number(audit.score)) ? Number(audit.score) : null,
      verdict: String(audit.verdict || ''),
      triggerType: String(audit.triggerType || ''),
      okCount: Number(audit.okCount) || 0,
      warnCount: Number(audit.warnCount) || 0,
      vetoCount: Number(audit.vetoCount) || 0,
      votes,
      metrics: audit.metrics && typeof audit.metrics === 'object' ? audit.metrics : {}
    };
  }

  return {
    VERSION: '1.0.0',
    evaluateCandle12Agents,
    strategyBucketFromAudit,
    compactAgentEvidence
  };
});

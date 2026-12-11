/**
 * MÓDULO 4 — js/strategy/risk-journal.js
 * Depende de: ./1-ingest-bridge.js, ./2-btc-liquidity.js e ./3-wyckoff-scanner.js
 * Responsabilidades:
 * 1. RiskEngine: Guardião determinístico com poder de veto, cálculo exato de lote
 *    Q = (C * R%) / (|Pe - Ps| + Pe * (f + s)), planos Via A (Rompimento/SOS) e Via B (Sweep/Spring/UTAD),
 *    disjuntor diário (-1,5%), limite de 3 trades/turno, pausa após 2 stops e trava de correlação BTC.
 * 2. ReportBuilder: Gerador do Relatório Obrigatório de 12 Pontos Institucionais separando
 *    Dados Observados, Interpretações, Hipóteses, Confirmações e Incertezas.
 * 3. TradeJournal: Diário estatístico persistente em localStorage com estatística por setup Wyckoff
 *    e exportação em .CSV para validação fora da amostra.
 */

import {
  INGEST_STATE,
  fmtPrice,
  fmtSigned,
  fmtCompactUsd
} from '../core/ingest-bridge.js';
import { BTC_LIQ_STATE } from '../market/btc-liquidity.js';
import { WYCKOFF_DRAWERS } from './wyckoff-scanner.js';

export const DEFAULT_RISK_CONFIG = Object.freeze({
  riskPerTrade: 0.005,        // 0,5% do capital por operação
  maxDailyDrawdown: 0.015,    // 1,5% de perda máxima diária (Disjuntor)
  maxLeverageCap: 3.0,        // Teto máximo de alavancagem efetiva (3x a banca)
  maxTradesPerDay: 3,         // Máximo de 3 operações no turno
  maxConsecutiveLosses: 2,    // Pausa obrigatória após 2 stops consecutivos
  cooldownMs: 60 * 60 * 1000, // 60 minutos de pausa disciplinar
  roundtripFee: 0.0010,       // 0,10% (Taker entrada + saída Binance USD-M)
  slippageBuffer: 0.0005,     // 0,05% buffer de slippage no stop
  minNetRR: 1.6               // Risco/Retorno líquido mínimo aceitável
});

const JOURNAL_STORAGE_KEY = 'encryptos_v5_journal';
const DAILY_STATS_KEY = 'encryptos_v5_daily';

/* =========================================================================
 * 1. GUARDIÃO DETERMINÍSTICO DE RISCO & DIMENSIONAMENTO DE POSIÇÃO
 * ========================================================================= */
export class RiskEngine {
  constructor(startingEquity = 10000, customConfig = {}) {
    this.cfg = { ...DEFAULT_RISK_CONFIG, ...customConfig };
    this.startingEquity = startingEquity;
    this.realizedPnlUsd = 0;
    this.tradesToday = 0;
    this.consecutiveLosses = 0;
    this.lastLossTimestamp = 0;
    this._loadDailyState();
  }

  _loadDailyState() {
    try {
      const raw = localStorage.getItem(DAILY_STATS_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        if (Number.isFinite(d.startingEquity) && d.startingEquity > 0) this.startingEquity = d.startingEquity;
        if (Number.isFinite(d.realizedPnlUsd)) this.realizedPnlUsd = d.realizedPnlUsd;
        if (Number.isFinite(d.tradesToday)) this.tradesToday = d.tradesToday;
        if (Number.isFinite(d.consecutiveLosses)) this.consecutiveLosses = d.consecutiveLosses;
        if (Number.isFinite(d.lastLossTimestamp)) this.lastLossTimestamp = d.lastLossTimestamp;
      }
    } catch {}
  }

  _saveDailyState() {
    try {
      localStorage.setItem(DAILY_STATS_KEY, JSON.stringify({
        startingEquity: this.startingEquity,
        realizedPnlUsd: this.realizedPnlUsd,
        tradesToday: this.tradesToday,
        consecutiveLosses: this.consecutiveLosses,
        lastLossTimestamp: this.lastLossTimestamp
      }));
    } catch {}
  }

  resetTurn(newCapital = null) {
    if (Number.isFinite(newCapital) && newCapital > 0) {
      this.startingEquity = newCapital;
    }
    this.realizedPnlUsd = 0;
    this.tradesToday = 0;
    this.consecutiveLosses = 0;
    this.lastLossTimestamp = 0;
    this._saveDailyState();
  }

  canOpenTrade(side = 'LONG', btcContext = null, openRecords = []) {
    const cap = Math.max(1, this.startingEquity);
    const ddPct = (this.realizedPnlUsd / cap) * 100;

    if (ddPct <= -(this.cfg.maxDailyDrawdown * 100)) {
      return {
        allowed: false,
        ddPct,
        reason: `Disjuntor Diário Ativado: perda acumulada de ${ddPct.toFixed(2)}% (limite -${(this.cfg.maxDailyDrawdown * 100).toFixed(2)}%).`
      };
    }

    if (this.tradesToday >= this.cfg.maxTradesPerDay) {
      return {
        allowed: false,
        ddPct,
        reason: `Limite de Frequência Atingido: ${this.tradesToday}/${this.cfg.maxTradesPerDay} operações executadas no turno.`
      };
    }

    if (this.consecutiveLosses >= this.cfg.maxConsecutiveLosses) {
      const elapsed = Date.now() - this.lastLossTimestamp;
      if (this.lastLossTimestamp > 0 && elapsed < this.cfg.cooldownMs) {
        const remMin = Math.max(1, Math.ceil((this.cfg.cooldownMs - elapsed) / 60000));
        return {
          allowed: false,
          ddPct,
          reason: `Pausa Obrigatória de Disciplina: ${this.consecutiveLosses} stops consecutivos (${remMin} min restantes).`
        };
      }
      return {
        allowed: false,
        ddPct,
        reason: `Pausa Obrigatória de Disciplina: ${this.consecutiveLosses} stops consecutivos atingidos.`
      };
    }

    // Trava de correlação: impede abrir Long e Short simultâneos quando o BTC está neutro/indefinido
    const hasOppositeOpen = openRecords.some((r) => r.status === 'OPEN' && r.side !== side);
    if (hasOppositeOpen && btcContext && btcContext.regime === 'NEUTRAL_RANGE') {
      return {
        allowed: false,
        ddPct,
        reason: 'Trava de Correlação: posição na direção oposta aberta enquanto o BTC segue em equilíbrio lateral.'
      };
    }

    return {
      allowed: true,
      ddPct,
      reason: 'Guardião de Risco Liberado • Disciplina Intacta'
    };
  }

  /**
   * Equação determinística exata:
   * Q = (C * R%) / (|Pe - Ps| + Pe * (f + s))
   */
  calculatePosition(params) {
    const capital = Math.max(0, Number(params.capital) || 0);
    const riskPctDec = Math.max(0.05, Number(params.riskPct) || 0.5) / 100;
    const side = params.side === 'SHORT' ? 'SHORT' : 'LONG';
    const maxLev = Math.max(0.5, Number(params.maxLev) || this.cfg.maxLeverageCap);
    const entry = Number(params.entry) || 0;
    const stop = Number(params.stop) || 0;
    const tp1 = Number(params.tp1) || 0;
    const tp2 = Number(params.tp2) || 0;
    const feeDec = (params.feePct !== undefined ? Number(params.feePct) / 100 : this.cfg.roundtripFee);
    const slipDec = (params.slipPct !== undefined ? Number(params.slipPct) / 100 : this.cfg.slippageBuffer);

    if (capital <= 0 || entry <= 0 || stop <= 0 || entry === stop) {
      return { valid: false, error: 'Preencha Capital, Entrada e Stop distintos.' };
    }
    if (side === 'LONG' && stop >= entry) {
      return { valid: false, error: 'Operação LONG exige Stop abaixo do preço de Entrada.' };
    }
    if (side === 'SHORT' && stop <= entry) {
      return { valid: false, error: 'Operação SHORT exige Stop acima do preço de Entrada.' };
    }

    const riskBudgetUsd = capital * riskPctDec;
    const costPerUnit = entry * (feeDec + slipDec);
    const technicalRiskPerUnit = Math.abs(entry - stop);
    const unitRiskTotal = technicalRiskPerUnit + costPerUnit;

    const rawQty = riskBudgetUsd / unitRiskTotal;
    const maxQtyByLeverage = (capital * maxLev) / entry;
    const cappedByLev = rawQty > maxQtyByLeverage;
    const qty = Math.min(rawQty, maxQtyByLeverage);

    const notionalUsd = qty * entry;
    const effectiveLev = capital > 0 ? notionalUsd / capital : 0;
    const actualRiskUsd = qty * unitRiskTotal;

    const grossReward1 = tp1 > 0 ? Math.abs(tp1 - entry) : 0;
    const grossReward2 = tp2 > 0 ? Math.abs(tp2 - entry) : 0;
    const netReward1PerUnit = Math.max(0, grossReward1 - costPerUnit);
    const netReward2PerUnit = Math.max(0, grossReward2 - costPerUnit);

    const netProfitTp1 = qty * netReward1PerUnit;
    const netProfitTp2 = qty * netReward2PerUnit;

    const rrGrossTp1 = technicalRiskPerUnit > 0 ? grossReward1 / technicalRiskPerUnit : 0;
    const rrGrossTp2 = technicalRiskPerUnit > 0 ? grossReward2 / technicalRiskPerUnit : 0;
    const rrNetTp1 = actualRiskUsd > 0 ? netProfitTp1 / actualRiskUsd : 0;
    const rrNetTp2 = actualRiskUsd > 0 ? netProfitTp2 / actualRiskUsd : 0;

    return {
      valid: true,
      symbol: params.symbol || 'UNKNOWN',
      capital,
      riskPct: riskPctDec * 100,
      side,
      entry,
      stop,
      tp1,
      tp2,
      qty,
      notionalUsd,
      effectiveLev,
      actualRiskUsd,
      technicalStopPct: (technicalRiskPerUnit / entry) * 100,
      netProfitTp1,
      netProfitTp2,
      rrGrossTp1,
      rrGrossTp2,
      rrNetTp1,
      rrNetTp2,
      cappedByLev,
      viable: rrNetTp2 >= this.cfg.minNetRR
    };
  }

  buildOperationalPlans(asset, customCapital = null) {
    const cap = customCapital || this.startingEquity;
    const p = asset.price;
    const liq = asset.liquidity;
    const ev = asset.evaluation;

    const tacUp = liq.highPool;
    const tacDn = liq.lowPool;
    const macroUp = liq.macroHighPool;
    const macroDn = liq.macroLowPool;
    const amp = Math.max(p * 0.012, (tacUp - tacDn) * 2.2);

    const isShortPreferred = ev?.drawer === WYCKOFF_DRAWERS.SELL_NOW ||
      (ev?.bias === 'SHORT') ||
      ((ev?.scoreShort || 0) > (ev?.scoreLong || 0) + 12);

    const decs = p >= 100 ? 2 : p >= 1 ? 4 : 6;
    const roundP = (v) => Number(v.toFixed(decs));

    if (isShortPreferred) {
      // Via A: Perda confirmada do suporte / SOW | Via B: Rejeição na piscina superior / UTAD (maior assimetria)
      const entryA = roundP(tacDn * 0.9992);
      const stopA = roundP(Math.max(p * 1.0042, tacUp * 1.0008));
      const tp1A = roundP(Math.min(tacDn - amp * 0.65, entryA - (stopA - entryA) * 1.7));
      const tp2A = roundP(Math.min(macroDn * 1.001, entryA - (stopA - entryA) * 3.0));

      const entryB = roundP(p + (tacUp - p) * 0.65);
      const stopB = roundP(liq.invalidationHigh);
      const tp1B = roundP(tacDn * 1.0005);
      const tp2B = roundP(Math.min(macroDn * 1.001, tacDn - amp * 1.1));

      const plans = {
        preferredSide: 'SHORT',
        viaA: {
          label: 'Via A (Perda Suporte / SOW 5m-15m)',
          side: 'SHORT',
          entry: entryA,
          stop: stopA,
          tp1: tp1A,
          tp2: tp2A,
          sizing: this.calculatePosition({ symbol: asset.symbol, capital: cap, side: 'SHORT', entry: entryA, stop: stopA, tp1: tp1A, tp2: tp2A })
        },
        viaB: {
          label: 'Via B (Rejeição Topo / UTAD 5m-15m)',
          side: 'SHORT',
          entry: entryB,
          stop: stopB,
          tp1: tp1B,
          tp2: tp2B,
          sizing: this.calculatePosition({ symbol: asset.symbol, capital: cap, side: 'SHORT', entry: entryB, stop: stopB, tp1: tp1B, tp2: tp2B })
        }
      };
      asset.plans = plans;
      return plans;
    }

    // Setup Comprador: Via A = Expansão SOS acima da piscina superior | Via B = Sweep & Reclaim / Spring na piscina inferior
    const entryA = roundP(tacUp * 1.0004);
    const stopA = roundP(Math.max(tacDn * 0.9985, entryA - Math.max(tacUp - tacDn, p * 0.0055)));
    const tp1A = roundP(Math.max(tacUp + amp * 0.75, entryA + (entryA - stopA) * 1.7));
    const tp2A = roundP(Math.max(macroUp * 0.999, entryA + (entryA - stopA) * 3.1));

    const entryB = roundP(tacDn * 1.0008);
    const stopB = roundP(liq.invalidationLow);
    const tp1B = roundP(tacUp * 0.9992);
    const tp2B = roundP(Math.max(macroUp * 0.999, tacUp + amp * 1.2));

    const plans = {
      preferredSide: 'LONG',
      viaA: {
        label: 'Via A (Expansão / SOS 5m-15m)',
        side: 'LONG',
        entry: entryA,
        stop: stopA,
        tp1: tp1A,
        tp2: tp2A,
        sizing: this.calculatePosition({ symbol: asset.symbol, capital: cap, side: 'LONG', entry: entryA, stop: stopA, tp1: tp1A, tp2: tp2A })
      },
      viaB: {
        label: 'Via B (Spring / Sweep & Reclaim)',
        side: 'LONG',
        entry: entryB,
        stop: stopB,
        tp1: tp1B,
        tp2: tp2B,
        sizing: this.calculatePosition({ symbol: asset.symbol, capital: cap, side: 'LONG', entry: entryB, stop: stopB, tp1: tp1B, tp2: tp2B })
      }
    };
    asset.plans = plans;
    return plans;
  }

  registerOpenedTrade(capitalUsed) {
    if (Number.isFinite(capitalUsed) && capitalUsed > 0) {
      this.startingEquity = capitalUsed;
    }
    this.tradesToday += 1;
    this._saveDailyState();
  }

  registerClosedTrade(pnlUsd) {
    this.realizedPnlUsd = Number((this.realizedPnlUsd + pnlUsd).toFixed(2));
    if (pnlUsd < 0) {
      this.consecutiveLosses += 1;
      this.lastLossTimestamp = Date.now();
    } else if (pnlUsd > 0) {
      this.consecutiveLosses = 0;
    }
    this._saveDailyState();
  }
}

/* =========================================================================
 * 2. GERADOR DO RELATÓRIO OBRIGATÓRIO DE 12 PONTOS INSTITUCIONAIS
 * ========================================================================= */
export class ReportBuilder {
  static generate12Points(asset, riskEngine, openRecords = []) {
    if (!asset || !asset.valid) {
      return {
        symbol: asset?.symbol || 'N/D',
        valid: false,
        points: [
          { n: '1. ATIVO', html: `<strong>${asset?.symbol || 'N/D'}</strong> — Payload incompleto ou truncado.`, plain: `${asset?.symbol || 'N/D'} — Payload incompleto.` },
          { n: '12. CONCLUSÃO OPERACIONAL', html: '<strong class="text-rose-400">DESCARTADO:</strong> Sem dados suficientes para validar entrada.', plain: 'DESCARTADO: Sem dados suficientes.' }
        ],
        plainText: 'DESCARTADO: Sem dados suficientes.'
      };
    }

    const ev = asset.evaluation;
    const liq = asset.liquidity;
    const btcCtx = BTC_LIQ_STATE.btcContext;
    const plans = riskEngine.buildOperationalPlans(asset);
    const guard = riskEngine.canOpenTrade(plans.preferredSide, btcCtx, openRecords);

    const fundingText = asset.fundingRate !== null
      ? `<strong class="font-mono text-cyan-300">${(asset.fundingRate * 100).toFixed(4)}%</strong>`
      : '<span class="text-rose-300 font-semibold">[Incerteza: Funding Rate ausente no JSON local]</span>';

    const cvdText = asset.liveWs?.cvdUsd
      ? `Saldo CVD observado: <strong class="font-mono ${asset.liveWs.cvdUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtCompactUsd(asset.liveWs.cvdUsd)}</strong>`
      : '<span class="text-rose-300 font-semibold">[Incerteza: CVD direto indisponível; agressão inferida por TPS + OI + deslocamento]</span>';

    const obSourceText = liq.hasOrderbook
      ? `<span class="text-emerald-300 font-semibold">[${liq.source}]</span>`
      : '<span class="text-rose-300 font-semibold">[Incerteza: Sem Order Book L2/Legend acoplado; mapeado por topos/fundos iguais da série]</span>';

    const hypothesisText = ev.laws.smartMoneyBuyingDivergence
      ? 'Participantes institucionais absorvendo oferta dentro da compressão (OI subindo + LSR caindo + força relativa contra BTC), construindo causa para expansão e captura dos stops acima.'
      : ev.laws.retailTrappedLongs
        ? 'Distribuição institucional concluída com contas menores presas compradas (LSR elevado + OI em queda), deixando o ativo vulnerável a liquidação em cascata (Long Squeeze).'
        : ev.laws.effortAbsorption
          ? 'Algoritmos de alta frequência absorvendo ordens agressoras sem permitir deslocamento proporcional do preço (divergência Esforço vs. Resultado).'
          : 'Mercado em equilíbrio bilateral ou construção passiva de causa (Fase B); exige gatilho confirmado nas extremidades antes de qualquer exposição.';

    let finalVerdict = ev.conclusionLabel;
    if (!guard.allowed) {
      finalVerdict = `Bloqueado pelo Guardião de Risco (${guard.reason})`;
    }

    const points = [
      {
        n: '1. ATIVO',
        html: `<strong>${asset.symbol}</strong> (Perpétuo USD-M) • Preço observado: <span class="font-mono text-white">$${fmtPrice(asset.price)}</span> (${fmtSigned(asset.change24h, 2, '%')} em 24h) • Gaveta Wyckoff: <strong>${ev.drawerMeta.icon} ${ev.drawerMeta.title}</strong> (${ev.setupLabel}).`
      },
      {
        n: '2. CONTEXTO',
        html: `<span class="text-cyan-300 font-semibold">[Dado observado]</span> Funil Top-Down: Macro EMA (1D=${fmtSigned(asset.emaTrend['1D'], 0)}, 4h=${fmtSigned(asset.emaTrend['4h'], 0)}, 1h=${fmtSigned(asset.emaTrend['1h'], 0)}) ➔ Gatilho (15m=${fmtSigned(asset.emaTrend['15m'], 0)}, 5m=${fmtSigned(asset.emaTrend['5m'], 0)}). Compressão: <strong>${ev.laws.rangeColorLabel}</strong>. Força relativa <code>exp_btc</code> (5m/15m/1h/4h): <span class="font-mono">${fmtSigned(asset.expBtc['5m'], 2)} / ${fmtSigned(asset.expBtc['15m'], 2)} / ${fmtSigned(asset.expBtc['1h'], 2)} / ${fmtSigned(asset.expBtc['4h'], 2)}</span>. <span class="text-emerald-300 font-semibold">[Filtro BTC]</span> ${btcCtx?.summary || 'BTC indisponível.'}`
      },
      {
        n: '3. LIQUIDEZ',
        html: `${obSourceText} Acima: piscina de <em>buy-stops</em> em <strong class="font-mono text-emerald-300">$${fmtPrice(liq.highPool)}</strong> (+${liq.distHighPct}%, ${liq.equalHighTouches} toque(s)) e alvo macro em <strong class="font-mono">$${fmtPrice(liq.macroHighPool)}</strong>. Abaixo: piscina de <em>sell-stops</em> em <strong class="font-mono text-rose-300">$${fmtPrice(liq.lowPool)}</strong> (-${liq.distLowPct}%, ${liq.equalLowTouches} toque(s)). Ímã dominante: <strong>${liq.magnetBias}</strong>.${liq.spoofingWarning ? ' <span class="text-amber-300 font-bold">[Alerta Spoofing: cancelamento elevado na 1h]</span>' : ''}`
      },
      {
        n: '4. POSICIONAMENTO',
        html: `<span class="text-cyan-300 font-semibold">[Dado observado]</span> Open Interest em <strong class="font-mono">${asset.oiUsd ? fmtCompactUsd(asset.oiUsd) : 'N/D'}</strong> (<code>oi_trend</code> 5m=${fmtSigned(asset.oiTrend['5m'], 2)}, 4h=${fmtSigned(asset.oiTrend['4h'], 2)}). Long/Short Ratio em <strong class="font-mono">${asset.lsr ? asset.lsr.toFixed(4) : 'N/D'}</strong> (<code>lsr_trend</code> 5m=${fmtSigned(asset.lsrTrend['5m'], 2)}, 4h=${fmtSigned(asset.lsrTrend['4h'], 2)}). Funding Rate: ${fundingText}.`
      },
      {
        n: '5. ATIVIDADE',
        html: `<span class="text-cyan-300 font-semibold">[Dado observado]</span> Cadência atual de <strong class="font-mono text-cyan-300">${asset.tps1m.toFixed(1)} trades/s</strong> no 1m (${asset.tpsAccelRatio}x o ritmo basal de ${asset.tpsBaseline}/s; anomalia Nível ${Math.round(asset.tradesLevel['1m'])}). ${cvdText}.`
      },
      {
        n: '6. HIPÓTESE',
        html: `<span class="text-amber-300 font-semibold">[Hipótese Institucional]</span> ${hypothesisText}`
      },
      {
        n: '7. CENÁRIO LONG',
        html: `Defesa estrutural acima de <strong class="font-mono">$${fmtPrice(liq.lowPool)}</strong>, entrada contínua de Open Interest (<code>oi_trend:5m &gt; 0</code>) e absorção da oferta em <strong class="font-mono text-emerald-300">$${fmtPrice(liq.highPool)}</strong> (ou captura rápida dos stops inferiores seguida de <em>Spring & Reclaim</em>).`
      },
      {
        n: '8. CENÁRIO SHORT',
        html: `Rompimento falso acima de <strong class="font-mono">$${fmtPrice(liq.highPool)}</strong> sem continuidade de fluxo (<em>UTAD / Long Trap</em>) ou perda confirmada de <strong class="font-mono text-rose-300">$${fmtPrice(liq.lowPool)}</strong> com aceleração vendedora e liquidação de comprados.`
      },
      {
        n: '9. GATILHO',
        html: `<span class="text-indigo-300 font-semibold">[Confirmação Necessária — Sem Antecipação]</span> <strong>${plans.viaA.label}:</strong> fecho/reteste em <strong class="font-mono">$${fmtPrice(plans.viaA.entry)}</strong> com TPS &ge; ${Math.max(5, Math.ceil(asset.tpsBaseline * 1.3))}/s. <strong>${plans.viaB.label}:</strong> captura de liquidez com retomada confirmada em <strong class="font-mono">$${fmtPrice(plans.viaB.entry)}</strong>.`
      },
      {
        n: '10. INVALIDAÇÃO',
        html: `Stop técnico posicionado em <strong class="font-mono text-rose-300">$${fmtPrice(plans.viaA.stop)}</strong> na Via A (distância de ${plans.viaA.sizing.technicalStopPct?.toFixed(2) || '--'}%) ou <strong class="font-mono text-rose-300">$${fmtPrice(plans.viaB.stop)}</strong> na Via B. Execução obrigatória com ordem <code>STOP_MARKET</code>.`
      },
      {
        n: '11. RISCO/RETORNO',
        html: `<strong>Via A:</strong> Alvo 1 em <strong class="font-mono text-emerald-300">$${fmtPrice(plans.viaA.tp1)}</strong> | Alvo 2 em <strong class="font-mono text-emerald-300">$${fmtPrice(plans.viaA.tp2)}</strong> (R/R Bruto <b class="font-mono">${plans.viaA.sizing.rrGrossTp2?.toFixed(2)}:1</b> | Líquido pós-taxas/slippage <b class="font-mono text-cyan-300">${plans.viaA.sizing.rrNetTp2?.toFixed(2)}:1</b>). <strong>Via B:</strong> Alvo 2 em <strong class="font-mono text-emerald-300">$${fmtPrice(plans.viaB.tp2)}</strong> (R/R Líquido <b class="font-mono text-cyan-300">${plans.viaB.sizing.rrNetTp2?.toFixed(2)}:1</b>).`
      },
      {
        n: '12. CONCLUSÃO',
        html: `<strong class="uppercase px-2 py-0.5 rounded ${ev.bias === 'LONG' ? 'bg-emerald-500/20 text-emerald-300' : ev.bias === 'SHORT' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}">${finalVerdict}</strong> • Fase ${ev.expansionPhase}/8 • Pilares: <b class="font-mono">${ev.pillars.count}/6</b> • Pré-Explosão: <b class="font-mono">${ev.preExplosionScore}/100</b>.`
      }
    ];

    const plainText = points
      .map((pItem) => `${pItem.n}\n${pItem.html.replace(/<[^>]+>/g, '')}`)
      .join('\n\n');

    return { symbol: asset.symbol, valid: true, plans, guard, points, plainText };
  }
}

/* =========================================================================
 * 3. DIÁRIO ESTATÍSTICO & AUDITORIA FORA DA AMOSTRA (TRADE JOURNAL)
 * ========================================================================= */
export class TradeJournal {
  constructor() {
    this.entries = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
      return raw ? (JSON.parse(raw) || []) : [];
    } catch {
      return [];
    }
  }

  _save() {
    try {
      localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(this.entries));
    } catch {}
  }

  recordTrade(asset, metrics) {
    const ev = asset?.evaluation;
    const record = {
      id: `TRD-${Date.now()}`,
      ts: Date.now(),
      symbol: metrics.symbol,
      side: metrics.side,
      wyckoffSetup: ev?.wyckoffSetup || 'MANUAL',
      drawer: ev?.drawer || 'MANUAL',
      entry: metrics.entry,
      stop: metrics.stop,
      tp1: metrics.tp1,
      tp2: metrics.tp2,
      qty: metrics.qty,
      riskUsd: metrics.actualRiskUsd,
      tp1Usd: metrics.netProfitTp1,
      tp2Usd: metrics.netProfitTp2,
      status: 'OPEN',
      pnlUsd: 0,
      sig: asset ? {
        score: metrics.side === 'SHORT' ? (ev?.scoreShort || 0) : (ev?.scoreLong || 0),
        pillars: ev?.pillars?.count || 0,
        preExp: ev?.preExplosionScore || 0,
        expBtc5m: asset.expBtc['5m'].toFixed(2),
        expBtc1h: asset.expBtc['1h'].toFixed(2),
        oi5m: asset.oiTrend['5m'].toFixed(2),
        lsr5m: asset.lsrTrend['5m'].toFixed(2),
        tps: asset.tps1m.toFixed(1),
        range: Math.round(asset.maxRangeAny)
      } : { score: 0, pillars: 0, preExp: 0, expBtc5m: '0', expBtc1h: '0', oi5m: '0', lsr5m: '0', tps: '0', range: 0 }
    };

    this.entries.unshift(record);
    this._save();
    return record;
  }

  resolveTrade(id, action) {
    const item = this.entries.find((t) => t.id === id);
    if (!item || item.status !== 'OPEN') return null;

    if (action === 'tp1') {
      item.status = 'WIN_TP1';
      item.pnlUsd = item.tp1Usd;
    } else if (action === 'tp2') {
      item.status = 'WIN_TP2';
      item.pnlUsd = item.tp2Usd;
    } else if (action === 'loss') {
      item.status = 'LOSS';
      item.pnlUsd = -item.riskUsd;
    } else {
      item.status = 'BREAKEVEN';
      item.pnlUsd = 0;
    }

    this._save();
    return item;
  }

  getSummaryStats() {
    const closed = this.entries.filter((e) => e.status !== 'OPEN');
    const wins = closed.filter((e) => e.pnlUsd > 0).length;
    const totalPnl = closed.reduce((acc, e) => acc + e.pnlUsd, 0);
    const winRate = closed.length > 0 ? (wins / closed.length) * 100 : 0;

    return {
      total: this.entries.length,
      openCount: this.entries.filter((e) => e.status === 'OPEN').length,
      closedCount: closed.length,
      wins,
      winRatePct: Number(winRate.toFixed(1)),
      totalNetPnlUsd: Number(totalPnl.toFixed(2))
    };
  }

  toCsvString() {
    const headers = [
      'ID', 'DataHora', 'Ativo', 'Direcao', 'SetupWyckoff', 'Gaveta',
      'Entrada', 'Stop', 'Alvo1', 'Alvo2', 'Quantidade', 'RiscoUSD', 'Status', 'PnL_Liquido_USD',
      'Score', 'Pilares', 'PreExplosao', 'exp_btc_5m', 'exp_btc_1h', 'oi_trend_5m', 'lsr_trend_5m', 'tps_1m', 'range_max'
    ];
    const rows = this.entries.map((t) => [
      t.id,
      new Date(t.ts).toISOString(),
      t.symbol,
      t.side,
      t.wyckoffSetup,
      t.drawer,
      t.entry,
      t.stop,
      t.tp1,
      t.tp2,
      t.qty.toFixed(5),
      t.riskUsd.toFixed(2),
      t.status,
      t.pnlUsd.toFixed(2),
      t.sig.score,
      t.sig.pillars,
      t.sig.preExp,
      t.sig.expBtc5m,
      t.sig.expBtc1h,
      t.sig.oi5m,
      t.sig.lsr5m,
      t.sig.tps,
      t.sig.range
    ].join(','));

    return [headers.join(','), ...rows].join('\n');
  }
}

export const GLOBAL_RISK_ENGINE = new RiskEngine(10000);
export const GLOBAL_JOURNAL = new TradeJournal();

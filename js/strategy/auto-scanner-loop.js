/**
 * ETAPA 2 — RADAR AUTOMÁTICO EM LOOP & AUTO-PAPERBOT v2.3 (js/strategy/auto-scanner-loop.js)
 * Zero dependências externas | Zero Build Step | Compatível com Safari iOS & GitHub Pages
 *
 * Novidades v2.2 (Integração com Cérebro Multi-Timeframe js/ml/adaptive-tf-learner.js):
 * 1. Auto-carrega ./js/ml/adaptive-tf-learner.js sem precisar editar o index.html.
 * 2. Opera cada moeda no seu PRÓPRIO Timeframe Campeão aprendido (ex: SOL em 15m, SUI em 5m, LINK em 1h, e 1m só quando aprovado pós-taxas).
 * 3. Aplica a Estratégia & DNA específico que mais acertou no passado daquela moeda e valida a Assinatura dos Gains.
 * 4. Pula automaticamente moedas marcadas em QUARENTENA (que deram prejuízo no Teste Cego OOS).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosAutoLoop = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const STORAGE_KEY = 'eq2_auto_loop_cfg_v1';

  const DEFAULT_LOOP_CFG = Object.freeze({
    enabled: false,
    intervalSec: 180,          // 180s (3m) padrão — seguro p/ Safari iOS e rate-limit
    tf: '15m',                 // Fallback inteligente p/ moedas ainda não treinadas (15m > 5m >> 1m)
    candleLimit: 240,
    useLearnedProfiles: true,  // Usa o Melhor Timeframe + Estratégia aprendidos p/ cada moeda!
    skipQuarantinedCoins: true,// Ignora moedas reprovadas em todos os TFs no Teste Cego OOS
    autoOpenPaperBot: true,    // Abre no Paper Bot respeitando o Guardião de Risco
    minScoreAPlus: 74,         // Score mínimo de Ignição Pura A+
    maxCoinsPerCycle: 18,      // Limite por ciclo p/ não sobrecarregar o celular
    dedupeWindowMs: 45 * 60 * 1000 // Evita reabrir a mesma moeda em 45 min
  });

  const FEE_SLIP_FRAC = 0.0015; // 0,15% (0,10% taxas + 0,05% slippage)
  const RISK_PER_TRADE_FRAC = 0.005; // 0,5% de risco por operação
  const MAX_LEV_CAP = 3.0; // Teto nocional 3x
  const MAX_RECENT_HITS = 30;
  const MAX_AUDIT_LOGS = 25;
  const DEFAULT_EXHAUSTION_WINDOW_BARS = 8;

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function calcIndicativeQty(plan, equity = 10000, sharedControl) {
    if (!plan || !Number.isFinite(plan.entry) || !Number.isFinite(plan.stop) || plan.entry <= 0) return 0;
    const risk = sharedControl?.risk || {};
    const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * FEE_SLIP_FRAC;
    if (unitRisk <= 0) return 0;
    const riskFrac = (Number(risk.riskPerTradePct) || (RISK_PER_TRADE_FRAC * 100)) / 100;
    const maxLeverage = Number(risk.maxLeverage || MAX_LEV_CAP);
    const rawQty = (equity * riskFrac) / unitRisk;
    const maxQty = (equity * maxLeverage) / plan.entry;
    const qty = Math.min(rawQty, maxQty);
    return plan.entry >= 100 ? Number(qty.toFixed(3)) : plan.entry >= 1 ? Number(qty.toFixed(2)) : Math.round(qty);
  }

  function evaluateDeskAutoLoopFilters(input = {}) {
    const requireLtbBreak = input.requireLtbBreak === true;
    const requireMedian20 = input.requireMedian20 !== false;
    const ltbBreakAvailable = input.ltbBreakAvailable === true;
    const aboveMedian20 = input.aboveMedian20 === true;
    const ltbPassed = !requireLtbBreak || ltbBreakAvailable;
    const median20Passed = !requireMedian20 || aboveMedian20;
    return {
      ok: ltbPassed && median20Passed,
      ltbPassed,
      median20Passed,
      veto: !ltbPassed ? 'ltb_break_required_missing_multi_tf' :
        (!median20Passed ? 'median20_below_required' : null)
    };
  }

  function isExhaustionContext(sample, exhaustionWindowBars = DEFAULT_EXHAUSTION_WINDOW_BARS) {
    if (!sample || typeof sample !== 'object') return false;
    const win = Math.max(2, Number(exhaustionWindowBars) || DEFAULT_EXHAUSTION_WINDOW_BARS);
    if (Boolean(sample.isExhausted)) return true;
    const rsi = Number(sample.rsi);
    const distBase = Number(sample.distFromBaseAtr);
    const runBars = Number(sample.streakBars ?? sample.barsInMove ?? 0);
    if (Number.isFinite(rsi) && rsi >= 76) return true;
    if (Number.isFinite(distBase) && distBase > 3.2) return true;
    if (Number.isFinite(runBars) && runBars >= win) return true;
    return false;
  }

  function formatHitSummaryLine(hit) {
    if (!hit || !hit.plan) return '';
    const p = hit.plan;
    const learnedTag = hit.learnedProfileUsed ? ` [🧠 TF Campeão ${String(hit.tf).toUpperCase()} · Conf ${hit.learnedConfidence}%]` : '';
    return [
      `🚀 ${hit.symbol} (${p.side} • ${String(hit.tf || '15m').toUpperCase()})${learnedTag}`,
      `Score A+: ${hit.score}/100 | Lote ref: ${hit.indicativeQty || 0}`,
      `Entrada: ${p.entry} | Stop: ${p.stop} | Liq1(BE): ${p.liq1 ?? '--'} | Surf: ${p.target ?? '--'}`,
      `Tese: ${hit.strategyName || 'Ignição Pura'}`
    ].join(' • ');
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_LOOP_CFG, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...DEFAULT_LOOP_CFG };
  }

  function saveCfg(cfg) {
    try {
      cfg.configUpdatedAt = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (_) {}
  }

  async function fetchJsonSafe(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  function mapKline(k) {
    return {
      time: Math.floor(k[0] / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4]),
      trades: Number(k[8]) || 0,
      takerBuyVol: parseFloat(k[10]) || parseFloat(k[7]) * 0.5
    };
  }

  class AutoScannerLoopController {
    constructor(getTerminalBridgeFn) {
      this.getBridge = typeof getTerminalBridgeFn === 'function' ? getTerminalBridgeFn : () => null;
      this.cfg = loadCfg();
      this.exhaustionWindowBars = DEFAULT_EXHAUSTION_WINDOW_BARS;
      this.timerId = null;
      this.runningCycle = false;
      this.cycleCount = 0;
      this.lastRunTs = 0;
      this.lastCycleDurationMs = 0;
      this.lastEvaluatedCount = 0;
      this.lastSkippedCooldown = 0;
      this.lastSkippedGuard = 0;
      this.lastSkippedExhaustion = 0;
      this.lastSkippedQuarantine = 0;
      this.lastTriggeredMap = new Map();
      this.recentHits = [];
      this.auditLog = [];
    }

    getStateSummary() {
      return {
        ...this.cfg,
        exhaustionWindowBars: this.exhaustionWindowBars,
        runningCycle: this.runningCycle,
        cycleCount: this.cycleCount,
        lastRunTs: this.lastRunTs,
        lastCycleDurationMs: this.lastCycleDurationMs,
        lastEvaluatedCount: this.lastEvaluatedCount,
        lastSkippedCooldown: this.lastSkippedCooldown,
        lastSkippedGuard: this.lastSkippedGuard,
        lastSkippedExhaustion: this.lastSkippedExhaustion,
        lastSkippedQuarantine: this.lastSkippedQuarantine,
        recentHits: this.recentHits.slice(0, 10),
        auditLog: this.auditLog.slice(0, 15)
      };
    }

    _pushAudit(msg, tone = 'info') {
      this.auditLog.unshift({ ts: Date.now(), msg, tone });
      if (this.auditLog.length > MAX_AUDIT_LOGS) this.auditLog.pop();
    }

    clearHistory() {
      this.recentHits = [];
      this.auditLog = [];
      this.lastTriggeredMap.clear();
      this._pushAudit('Histórico de sinais e cooldown do loop resetado.', 'info');
      this._notifyUi();
    }

    updateConfig(partial) {
      const sanitized = { ...partial };
      if (sanitized.exhaustionWindowBars !== undefined) {
        this.exhaustionWindowBars = Math.max(2, Math.min(30, Number(sanitized.exhaustionWindowBars) || DEFAULT_EXHAUSTION_WINDOW_BARS));
      }
      if (sanitized.intervalSec !== undefined) {
        sanitized.intervalSec = Math.max(30, Number(sanitized.intervalSec) || DEFAULT_LOOP_CFG.intervalSec);
      }
      if (sanitized.minScoreAPlus !== undefined) {
        sanitized.minScoreAPlus = Math.max(50, Math.min(99, Number(sanitized.minScoreAPlus) || DEFAULT_LOOP_CFG.minScoreAPlus));
      }
      if (sanitized.maxCoinsPerCycle !== undefined) {
        sanitized.maxCoinsPerCycle = Math.max(3, Math.min(35, Number(sanitized.maxCoinsPerCycle) || DEFAULT_LOOP_CFG.maxCoinsPerCycle));
      }
      this.cfg = { ...this.cfg, ...sanitized };
      saveCfg(this.cfg);
      if (this.cfg.enabled) {
        this.startTimer();
      } else {
        this.stopTimer();
      }
      this._notifyUi();
      return this.getStateSummary();
    }

    toggleEnabled() {
      const next = !this.cfg.enabled;
      this.updateConfig({ enabled: next });
      if (next) {
        const modeTxt = this.cfg.useLearnedProfiles !== false ? 'Multi-TF Adaptativo por Moeda' : this.cfg.tf.toUpperCase();
        this._pushAudit(`Radar automático ligado (${modeTxt} a cada ${this.cfg.intervalSec}s).`, 'ok');
        this.runCycleNow(true);
      } else {
        this._pushAudit('Radar automático pausado pelo usuário.', 'info');
        this._notifyUi();
      }
      return next;
    }

    startTimer() {
      this.stopTimer();
      if (!this.cfg.enabled) return;
      const ms = Math.max(30, Number(this.cfg.intervalSec) || 180) * 1000;
      this.timerId = setInterval(() => {
        if (!document.hidden && !this.runningCycle) {
          this.runCycleNow(false);
        }
      }, ms);
    }

    stopTimer() {
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
    }

    _notifyUi() {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('eq2:loop-state', { detail: this.getStateSummary() }));
      }
    }

    _pickCandidateSymbols(bridge) {
      const learner = typeof globalThis !== 'undefined' ? globalThis.EncryptosAdaptiveLearner : null;
      const useLearned = this.cfg.useLearnedProfiles !== false && Boolean(learner);
      const skipQuar = this.cfg.skipQuarantinedCoins !== false && Boolean(learner);

      const out = [];
      const validAssets = Array.isArray(bridge?.validAssets) ? bridge.validAssets : [];

      // Ordena somando o Score Ao Vivo do Scanner + Bônus de Confiança da Memória Aprendida da Moeda!
      const rankedFromSnap = validAssets
        .filter((a) => {
          if (!a || !a.symbol || a.symbol === 'BTCUSDT') return false;
          if (isExhaustionContext(a, this.exhaustionWindowBars)) return false;
          const sym = normSym(a.symbol);
          if (skipQuar && learner.isQuarantined(sym)) {
            this.lastSkippedQuarantine += 1;
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const profA = useLearned ? learner.getApprovedProfile(a.symbol) : null;
          const profB = useLearned ? learner.getApprovedProfile(b.symbol) : null;
          const scoreA = (a.ignitionLong || 0) + (profA ? (profA.confidence || 60) * 0.22 : 0);
          const scoreB = (b.ignitionLong || 0) + (profB ? (profB.confidence || 60) * 0.22 : 0);
          return scoreB - scoreA;
        })
        .slice(0, this.cfg.maxCoinsPerCycle)
        .map((a) => normSym(a.symbol));

      for (const s of rankedFromSnap) {
        if (!out.includes(s)) out.push(s);
      }

      // Inclui também moedas A+ já aprendidas na memória caso o snapshot demo seja curto
      if (useLearned && out.length < this.cfg.maxCoinsPerCycle) {
        const learnedSum = learner.getSummaryStats?.();
        for (const p of learnedSum?.profiles || []) {
          if (out.length >= this.cfg.maxCoinsPerCycle) break;
          if (p.status !== 'QUARANTINE' && !out.includes(p.symbol)) {
            out.push(p.symbol);
          }
        }
      }

      const fallbackPool = ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'BNBUSDT'];
      for (const s of fallbackPool) {
        if (out.length >= this.cfg.maxCoinsPerCycle) break;
        if (skipQuar && learner.isQuarantined(s)) continue;
        if (!out.includes(s)) out.push(s);
      }
      return out.slice(0, this.cfg.maxCoinsPerCycle);
    }

    async runCycleNow(manual = false) {
      const engine = typeof window !== 'undefined' ? window.EncryptosBacktestEngine : null;
      if (!engine || typeof engine.runFullOptimization !== 'function') {
        if (manual) this.getBridge()?.toast?.('Motor js/strategy/backtest-engine.js não encontrado.', 'error');
        this._pushAudit('Falha: EncryptosBacktestEngine indisponível.', 'warn');
        this._notifyUi();
        return [];
      }
      if (this.runningCycle) return [];

      const learner = typeof globalThis !== 'undefined' ? globalThis.EncryptosAdaptiveLearner : null;
      const useLearned = this.cfg.useLearnedProfiles !== false && Boolean(learner);

      const bridge = this.getBridge();
      const startedAt = Date.now();
      this.runningCycle = true;
      this.cycleCount += 1;
      this.lastRunTs = startedAt;
      this.lastEvaluatedCount = 0;
      this.lastSkippedCooldown = 0;
      this.lastSkippedGuard = 0;
      this.lastSkippedExhaustion = 0;
      this.lastSkippedQuarantine = 0;
      this._notifyUi();

      const foundSignals = [];
      const sharedControl = root.EncryptosEngineControl?.getConfig?.() || null;
      const sharedRisk = sharedControl?.risk || {};
      const sharedStrategy = sharedControl?.strategy || {};
      const fallbackTf = sharedControl?.mtf?.entryTf || this.cfg.tf || '15m';
      const lim = Number(this.cfg.candleLimit) || 240;
      const periodMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' };

      // Cache de candles do BTC por timeframe no mesmo ciclo (evita baixar BTC repetido!)
      const btcCandlesCacheByTf = new Map();
      const getBtcForTf = async (targetTf) => {
        if (btcCandlesCacheByTf.has(targetTf)) return btcCandlesCacheByTf.get(targetTf);
        const raw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${targetTf}&limit=${lim}`);
        const mapped = Array.isArray(raw) ? raw.map(mapKline) : [];
        btcCandlesCacheByTf.set(targetTf, mapped);
        return mapped;
      };

      try {
        const candidates = this._pickCandidateSymbols(bridge);
        const baseSavedDna = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];
        const panelMaster = engine.getGlobalPanelStrategy ? engine.getGlobalPanelStrategy() : null;

        for (const sym of candidates) {
          if (document.hidden && !manual) break;

          // Consulta o Timeframe Campeão e Estratégia aprendida especificamente para esta moeda!
          const learnedProf = useLearned ? learner.getApprovedProfile(sym) : null;
          const timeframeLayers = root.EncryptosEngineControl
            ? root.EncryptosEngineControl.resolveTimeframes(fallbackTf, learnedProf?.bestTf || null, sharedControl)
            : null;
          let coinTf = timeframeLayers?.entryTf || learnedProf?.bestTf || fallbackTf;

          // Proteção extra: nunca roda 1m às cegas em moeda não aprovada explicitamente para 1m!
          if (coinTf === '1m' && (!learnedProf || learnedProf.bestTf !== '1m')) coinTf = '5m';
          if ((sharedControl?.mtf?.enabled || sharedStrategy.requireLtbBreak === true) && root.EncryptosFractalEngine?.prefetchHtfContext) {
            const filterOnlyTimeframes = sharedControl?.mtf?.enabled ? undefined : ['1h', '4h'];
            await root.EncryptosFractalEngine.prefetchHtfContext(sym, filterOnlyTimeframes);
          }

          const derivPeriod = periodMap[coinTf] || '15m';

          const [btcCandles, klRaw, oiRaw, lsrRaw] = await Promise.all([
            getBtcForTf(coinTf),
            fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${coinTf}&limit=${lim}`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=120`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=120`)
          ]);
          if (!Array.isArray(klRaw) || klRaw.length < 40) continue;

          this.lastEvaluatedCount += 1;

          const candles = klRaw.map(mapKline);
          const lastCandle = candles[candles.length - 1];

          // Desk hard gates are applied before the signal can enter the Paper Bot bridge.
          const rawEassets = bridge?.getRawAsset?.(sym) || {};
          const technicalApi = root.EncryptosDeskTechnicalPack;
          const technicalPack = technicalApi?.calcTechPack ? technicalApi.calcTechPack(candles, coinTf) : null;
          const closedIndex = Math.max(0, candles.length - 2);
          const aboveMedian20 = Boolean(
            technicalPack && Number.isFinite(Number(technicalPack.med20?.[closedIndex])) &&
            Number(candles[closedIndex]?.close) >= Number(technicalPack.med20[closedIndex])
          );
          let phaseMetrics = null;
          if (sharedStrategy.requireMedian20 !== false && root.EncryptosPhasesF1F6?.evaluateCoinPhases) {
            try {
              const fiveMinuteCandles = coinTf === '5m'
                ? candles
                : await root.EncryptosPhasesF1F6.fetchCandlesSafe(sym, '5m', 64);
              const phaseResult = root.EncryptosPhasesF1F6.evaluateCoinPhases({
                symbol: sym,
                coinEas: rawEassets,
                candles5m: fiveMinuteCandles
              });
              phaseMetrics = phaseResult?.metrics || null;
            } catch (error) {
              this._pushAudit(`Não foi possível calcular as métricas Mediana 20 de ${sym}: ${error?.message || 'sem dados'}`, 'warn');
            }
          }
          const tradesMedianRatio = Number(phaseMetrics?.tradesMedianRatio) || 1.1;
          const volumeMedianRatio = Number(phaseMetrics?.volMedianRatio) || 1.1;
          const tps1 = Number(rawEassets['trades_second:1m'] ?? rawEassets.tradesPerSecond ?? 0) || 0;
          const activityConfirmed = tradesMedianRatio >= 1.1 || volumeMedianRatio >= 1.2 || tps1 >= 12;

          let ltbBreakTimeframes = [];
          if (sharedStrategy.requireLtbBreak === true) {
            const frameRows = [
              { timeframe: coinTf, candles: candles },
              { timeframe: '1h', candles: root.EncryptosFractalEngine?.getCachedHtfCandles?.(sym, '1h') || [] },
              { timeframe: '4h', candles: root.EncryptosFractalEngine?.getCachedHtfCandles?.(sym, '4h') || [] }
            ];
            ltbBreakTimeframes = frameRows.filter((frame) => Array.isArray(frame.candles) && frame.candles.length >= 20)
              .filter((frame) => technicalApi?.calcTechPack?.(frame.candles, frame.timeframe)?.ltb?.broken === true)
              .map((frame) => frame.timeframe);
          }
          const deskFilterResult = evaluateDeskAutoLoopFilters({
            requireLtbBreak: sharedStrategy.requireLtbBreak,
            ltbBreakAvailable: ltbBreakTimeframes.length > 0,
            requireMedian20: sharedStrategy.requireMedian20,
            aboveMedian20
          });
          const deskFilterEvidence = {
            ok: deskFilterResult.ok,
            ltbBroken: ltbBreakTimeframes.length > 0,
            ltbBreakTimeframes,
            aboveMedian20,
            tradesMedianRatio,
            volumeMedianRatio,
            tps1,
            activityConfirmed
          };
          if (!deskFilterResult.ok) {
            this.lastSkippedGuard += 1;
            const reason = deskFilterResult.veto === 'ltb_break_required_missing_multi_tf'
              ? 'LTB obrigatória: nenhum rompimento confirmado em TF atual/1H/4H'
              : 'Mediana 20 obrigatória: candle fechado abaixo da mediana';
            this._pushAudit(`🛡️ Desk vetou ${sym}: ${reason}`, 'warn');
            continue;
          }
          const oiPoints = Array.isArray(oiRaw)
            ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value))
            : [];
          const lsrPoints = Array.isArray(lsrRaw)
            ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value))
            : [];

          // Injeta o DNA aprendido da própria moeda na lista de candidatos do motor
          const coinDnaList = [...baseSavedDna];
          if (learnedProf?.dnaSpec && !coinDnaList.some((d) => d.id === learnedProf.dnaSpec.id)) {
            coinDnaList.unshift(learnedProf.dnaSpec);
          }

          let opt = null;
          try {
            opt = engine.runFullOptimization({
              symbol: sym,
              tf: coinTf,
              mode: 'IGNITION_LONG',
              candles,
              btcCandles: sym === 'BTCUSDT' ? candles : btcCandles,
              oiPoints,
              lsrPoints,
              fundingRate: bridge?.getFundingRate?.(sym) ?? null,
              eassetsSnapshot: bridge?.getRawAsset?.(sym) || null,
              timelineRows: bridge?.getTimelineRows?.(sym) || null,
              savedDnaSpecs: coinDnaList,
              config: {
                leverage: Number(sharedRisk.maxLeverage || sharedRisk.leverage || 10),
                stopMode: sharedRisk.stopMode || 'STRUCTURAL',
                stopFixedPct: Number(sharedRisk.fixedStopPct || 3),
                stopAtrMult: Number(sharedRisk.atrStopMult || 1.5),
                beTriggerPct: Number(sharedRisk.beTriggerRoePct ?? 8),
                totalCostPct: FEE_SLIP_FRAC
              },
              forceStrategyId: (!panelMaster && learnedProf) ? (learnedProf.dnaSpec?.id || learnedProf.rawStrategyId) : undefined,
              usePanelMaster: Boolean(panelMaster)
            });
          } catch (err) {
            this._pushAudit(`Erro ao avaliar ${sym}: ${err?.message || 'falha no motor'}`, 'warn');
            continue;
          }

          const lv = opt?.liveStatus;
          const plan = lv?.livePlan || lv?.tacticalPlan;
          const lastFeat = Array.isArray(opt?.features) && opt.features.length ? opt.features[opt.features.length - 1] : null;

          if (isExhaustionContext(lastFeat || bridge?.getRawAsset?.(sym) || lastCandle, this.exhaustionWindowBars)) {
            this.lastSkippedExhaustion += 1;
            continue;
          }

          // Checa aderência à Assinatura Histórica dos Gains aprendida para esta moeda
          const sigAlign = (learnedProf && learner?.evaluateSignatureAlignment)
            ? learner.evaluateSignatureAlignment(sym, lastFeat)
            : { matched: false, score: 50, details: [] };

          const effectiveScore = Math.min(100, Math.round((lv?.scoreLong || 0) + (sigAlign.matched ? 4 : 0)));

          const isQualified = Boolean(
            opt?.ok &&
            lv &&
            lv.neural16D?.verdict !== 'TRAP_VETO' &&
            plan &&
            effectiveScore >= this.cfg.minScoreAPlus &&
            (lv.directTrigger || (effectiveScore >= 80 && sigAlign.matched))
          );

          if (!isQualified) continue;

          const lastHitTs = this.lastTriggeredMap.get(sym) || 0;
          if (Date.now() - lastHitTs < this.cfg.dedupeWindowMs) {
            this.lastSkippedCooldown += 1;
            continue;
          }

          const equityRef = Number(bridge?.getEquity?.()) || 10000;
          const indicativeQty = calcIndicativeQty(plan, equityRef, { risk: Object.assign({}, sharedRisk, { riskPerTradePct: Number(sharedRisk.riskPerTradePct) || 0.5 }) });

          this.lastTriggeredMap.set(sym, Date.now());
          const signalTs = Date.now();
          const signalId = `RADAR_LOOP_${sym}_${this.cycleCount}_${signalTs}`;
          const bestStats = opt?.best?.stats || {};
          const oiCandidate = rawEassets['oi_trend:5m'] ?? rawEassets.oi_trend ?? rawEassets.oiTrend5m ??
            lastFeat?.oiTrend ?? lastFeat?.oiTrend5m ?? lastFeat?.oiChangePct ?? lastFeat?.oiTrendPct;
          const oiTrend = oiCandidate === null || oiCandidate === undefined || oiCandidate === ''
            ? undefined
            : (Number.isFinite(Number(oiCandidate)) ? Number(oiCandidate) : undefined);
          const mlCandidate = lv.neural16D?.probability ?? lv.neural16D?.prob ?? lv.neural16D?.winProbability ??
            lv.realMl?.probability ?? lv.realMl?.prob;
          const mlProb = mlCandidate === null || mlCandidate === undefined || mlCandidate === ''
            ? undefined
            : (Number.isFinite(Number(mlCandidate)) ? Number(mlCandidate) : undefined);
          const signalMetrics = {
            rsi: Number.isFinite(Number(lastFeat?.rsi)) ? Number(lastFeat.rsi) : undefined,
            oiTrend,
            exp: Number.isFinite(Number(lastFeat?.exp)) ? Number(lastFeat.exp) : undefined,
            expBtc: Number.isFinite(Number(lastFeat?.expBtc)) ? Number(lastFeat.expBtc) : undefined,
            tpsJumpRatio: Number.isFinite(Number(lastFeat?.tpsJumpRatio)) ? Number(lastFeat.tpsJumpRatio) : undefined,
            distFromBaseAtr: Number.isFinite(Number(lastFeat?.distFromBaseAtr)) ? Number(lastFeat.distFromBaseAtr) : undefined,
            rangeLvl: Number.isFinite(Number(lastFeat?.rangeLvl)) ? Number(lastFeat.rangeLvl) : undefined,
            aboveMedian20,
            tradesMedianRatio,
            volumeMedianRatio,
            tps1,
            ltbBroken: deskFilterEvidence.ltbBroken,
            ltbBreakTimeframes
          };
          const signalStats = {
            totalExec: Number(bestStats.totalExec) || 0,
            winRate: Number.isFinite(Number(bestStats.winRate)) ? Number(bestStats.winRate) : undefined,
            oosNetPct: Number.isFinite(Number(bestStats.oosNetPct)) ? Number(bestStats.oosNetPct) : undefined,
            netReturnPct: Number.isFinite(Number(bestStats.netReturnPct)) ? Number(bestStats.netReturnPct) : undefined
          };
          const hit = {
            id: signalId,
            signalId,
            sourcePipeline: 'RADAR_AUTO_LOOP',
            cycleNumber: this.cycleCount,
            signalTs,
            symbol: sym,
            tf: coinTf,
            leverage: Number(sharedRisk.maxLeverage || sharedRisk.leverage || plan.leverage || 10),
            stopMode: sharedRisk.stopMode || 'STRUCTURAL',
            atrPct: Number(lastFeat?.atrPct) || (Number(lastFeat?.atr) > 0 && Number(lastFeat?.close || lastCandle.close) > 0 ? (Number(lastFeat.atr) / Number(lastFeat.close || lastCandle.close)) * 100 : undefined),
            learnedProfileUsed: Boolean(learnedProf),
            learnedConfidence: learnedProf?.confidence || null,
            signatureMatched: sigAlign.matched,
            score: effectiveScore,
            scoreRaw: Number(lv?.scoreLong) || 0,
            scoreThreshold: Number(this.cfg.minScoreAPlus) || 74,
            isAPlus: Boolean(lv.isAPlus || sigAlign.matched),
            directTrigger: Boolean(lv.directTrigger),
            neuralVerdict: lv.neural16D?.verdict || null,
            mlProb,
            oiTrend,
            stats: signalStats,
            signalMetrics,
            ltbBroken: deskFilterEvidence.ltbBroken,
            ltbBreakTimeframes: ltbBreakTimeframes.slice(),
            aboveMedian20,
            tradesMedianRatio,
            volumeMedianRatio,
            tps1,
            activityConfirmed,
            deskFilterEvidence,
            exhaustionWindowBars: this.exhaustionWindowBars,
            strategyName: lv.strategyName,
            reasons: [...(lv.reasons || []), ...(sigAlign.details || [])],
            plan,
            indicativeQty,
            formattedSummary: '',
            ts: signalTs
          };
          hit.formattedSummary = formatHitSummaryLine(hit);

          foundSignals.push(hit);
          this.recentHits.unshift(hit);
          if (this.recentHits.length > MAX_RECENT_HITS) this.recentHits.pop();
          this._pushAudit(
            `🚀 ${sym} [${coinTf.toUpperCase()}${learnedProf ? ' 🧠' : ''}] (${plan.side} · Score ${effectiveScore} · Q:${indicativeQty})`,
            'ok'
          );

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('eq2:auto-signal', { detail: hit }));
          }

          if (this.cfg.autoOpenPaperBot && typeof bridge?.dispatchToPaperBot === 'function') {
            const dispatched = bridge.dispatchToPaperBot(hit);
            if (dispatched === false) {
              this.lastSkippedGuard += 1;
              this._pushAudit(`🛡️ Guardião vetou abertura automática de ${sym}`, 'warn');
            }
          }
        }

        this.lastCycleDurationMs = Date.now() - startedAt;
        if (!foundSignals.length) {
          const quarTxt = this.lastSkippedQuarantine > 0 ? ` (${this.lastSkippedQuarantine} em quarentena)` : '';
          this._pushAudit(
            `Ciclo #${this.cycleCount} (${(this.lastCycleDurationMs / 1000).toFixed(1)}s): ${this.lastEvaluatedCount} pares no seu TF campeão${quarTxt}, nenhum A+ (≥${this.cfg.minScoreAPlus}).`,
            'info'
          );
        }

        if (manual) {
          if (foundSignals.length) {
            bridge?.toast?.(`🤖 Radar Multi-TF: ${foundSignals.length} sinal(is) A+ encontrado(s)!`, 'success');
          } else {
            bridge?.toast?.(`🤖 Radar Multi-TF varreu ${this.lastEvaluatedCount} moedas nos seus TFs campeões: nenhum A+ agora.`, 'info');
          }
        }

        return foundSignals;
      } finally {
        this.lastCycleDurationMs = Date.now() - startedAt;
        this.runningCycle = false;
        this._notifyUi();
      }
    }
  }

  // Auto-carrega o Cérebro Multi-TF (./js/ml/adaptive-tf-learner.js) dentro do index.html sem exigir edição no HTML!
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const ensureLearnerLoaded = () => {
      setTimeout(() => {
        if (window.EncryptosAdaptiveLearner) return;
        const sc = document.createElement('script');
        sc.src = './js/ml/adaptive-tf-learner.js?v=1.0';
        sc.async = true;
        (document.head || document.documentElement).appendChild(sc);
      }, 320);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ensureLearnerLoaded);
    } else {
      ensureLearnerLoaded();
    }
  }

  return {
    VERSION: '2.3.0-adaptive-tf-desk-filters',
    DEFAULT_LOOP_CFG,
    DEFAULT_EXHAUSTION_WINDOW_BARS,
    AutoScannerLoopController,
    isExhaustionContext,
    evaluateDeskAutoLoopFilters,
    calcIndicativeQty,
    formatHitSummaryLine
  };
});
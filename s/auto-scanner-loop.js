/**
 * ETAPA 2 — RADAR AUTOMÁTICO EM LOOP & AUTO-PAPERBOT (js/auto-scanner-loop.js)
 * Zero dependências externas | Zero Build Step | Compatível com Safari iOS & GitHub Pages
 *
 * Responsabilidades:
 * 1. Roda em loop configurável (OFF / 1m / 3m / 5m) sobre o eAssets carregado e/ou top pares Binance USD-M.
 * 2. Avalia cada ativo no EncryptosBacktestEngine v2.0 (Ignição Pura + Compressão R3-R5 + CVD + BTC + Anti-Trap).
 * 3. Dispara automaticamente para o Paper Bot do index.html apenas sinais A+ (score >= 74, direto ou pré-ignição),
 *    respeitando o Guardião de Risco (disjuntor -1,5%, máx 3 trades/turno, pausa após 2 stops e anti-duplicidade).
 * 4. Emite evento customizado 'eq2:auto-signal' pronto para a Etapa 3 (Alertas Telegram).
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
    intervalSec: 180,       // 180s (3m) padrão — seguro p/ Safari iOS e rate-limit
    tf: '5m',
    candleLimit: 240,
    autoOpenPaperBot: true, // Abre no Paper Bot respeitando o Guardião de Risco
    minScoreAPlus: 74,      // Score mínimo de Ignição Pura A+
    maxCoinsPerCycle: 18,   // Limite por ciclo p/ não sobrecarregar o celular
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

  function calcIndicativeQty(plan, equity = 10000) {
    if (!plan || !Number.isFinite(plan.entry) || !Number.isFinite(plan.stop) || plan.entry <= 0) return 0;
    const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * FEE_SLIP_FRAC;
    if (unitRisk <= 0) return 0;
    const rawQty = (equity * RISK_PER_TRADE_FRAC) / unitRisk;
    const maxQty = (equity * MAX_LEV_CAP) / plan.entry;
    const qty = Math.min(rawQty, maxQty);
    return plan.entry >= 100 ? Number(qty.toFixed(3)) : plan.entry >= 1 ? Number(qty.toFixed(2)) : Math.round(qty);
  }

  /**
   * Avalia se uma vela ou feature específica já está em estado de exaustão
   * (esticamento tardio após sequência de velas, RSI elevado ou distância excessiva da base).
   */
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
    return [
      `🚀 ${hit.symbol} (${p.side} • ${String(hit.tf || '5m').toUpperCase()})`,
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
      this.lastTriggeredMap = new Map(); // symbol -> timestamp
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
        this._pushAudit(`Radar automático ligado (${this.cfg.tf.toUpperCase()} a cada ${this.cfg.intervalSec}s).`, 'ok');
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
      const out = [];
      const validAssets = Array.isArray(bridge?.validAssets) ? bridge.validAssets : [];

      // Prioriza moedas com maior score de Ignição Pura no snapshot atual do eAssets (exclui exaustão)
      const rankedFromSnap = validAssets
        .filter((a) => a && a.symbol && a.symbol !== 'BTCUSDT' && !isExhaustionContext(a, this.exhaustionWindowBars))
        .sort((a, b) => (b.ignitionLong || 0) - (a.ignitionLong || 0))
        .slice(0, this.cfg.maxCoinsPerCycle)
        .map((a) => normSym(a.symbol));

      for (const s of rankedFromSnap) {
        if (!out.includes(s)) out.push(s);
      }

      // Completa com pares líquidos caso o snapshot não tenha itens suficientes
      const fallbackPool = ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', '1000PEPEUSDT'];
      for (const s of fallbackPool) {
        if (out.length >= this.cfg.maxCoinsPerCycle) break;
        if (!out.includes(s)) out.push(s);
      }
      return out.slice(0, this.cfg.maxCoinsPerCycle);
    }

    async runCycleNow(manual = false) {
      const engine = typeof window !== 'undefined' ? window.EncryptosBacktestEngine : null;
      if (!engine || typeof engine.runFullOptimization !== 'function') {
        if (manual) this.getBridge()?.toast?.('Motor js/backtest-engine.js não encontrado.', 'error');
        this._pushAudit('Falha: EncryptosBacktestEngine indisponível.', 'warn');
        this._notifyUi();
        return [];
      }
      if (this.runningCycle) return [];

      const bridge = this.getBridge();
      const startedAt = Date.now();
      this.runningCycle = true;
      this.cycleCount += 1;
      this.lastRunTs = startedAt;
      this.lastEvaluatedCount = 0;
      this.lastSkippedCooldown = 0;
      this.lastSkippedGuard = 0;
      this.lastSkippedExhaustion = 0;
      this._notifyUi();

      const foundSignals = [];
      const tf = this.cfg.tf || '5m';
      const lim = Number(this.cfg.candleLimit) || 240;

      try {
        const candidates = this._pickCandidateSymbols(bridge);
        const btcRaw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${lim}`);
        const btcCandles = Array.isArray(btcRaw) ? btcRaw.map(mapKline) : [];

        const periodMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' };
        const derivPeriod = periodMap[tf] || '5m';
        const savedDna = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];
        const panelMaster = engine.getGlobalPanelStrategy ? engine.getGlobalPanelStrategy() : null;

        for (const sym of candidates) {
          if (document.hidden && !manual) break;

          const [klRaw, oiRaw, lsrRaw] = await Promise.all([
            fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${lim}`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=120`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=120`)
          ]);
          if (!Array.isArray(klRaw) || klRaw.length < 40) continue;

          this.lastEvaluatedCount += 1;

          const candles = klRaw.map(mapKline);
          const lastCandle = candles[candles.length - 1];
          const oiPoints = Array.isArray(oiRaw)
            ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value))
            : [];
          const lsrPoints = Array.isArray(lsrRaw)
            ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value))
            : [];

          let opt = null;
          try {
            opt = engine.runFullOptimization({
              symbol: sym,
              tf,
              mode: 'IGNITION_LONG',
              candles,
              btcCandles: sym === 'BTCUSDT' ? candles : btcCandles,
              oiPoints,
              lsrPoints,
              fundingRate: bridge?.getFundingRate?.(sym) ?? null,
              eassetsSnapshot: bridge?.getRawAsset?.(sym) || null,
              timelineRows: bridge?.getTimelineRows?.(sym) || null,
              savedDnaSpecs: savedDna,
              usePanelMaster: Boolean(panelMaster)
            });
          } catch (err) {
            this._pushAudit(`Erro ao avaliar ${sym}: ${err?.message || 'falha no motor'}`, 'warn');
            if (manual) bridge?.toast?.(`⚠️ Erro no motor (${sym}): ${err?.message || 'verifique js/backtest-engine.js'}`, 'error');
            continue;
          }

          const lv = opt?.liveStatus;
          const plan = lv?.livePlan || lv?.tacticalPlan;
          const lastFeat = Array.isArray(opt?.features) && opt.features.length ? opt.features[opt.features.length - 1] : null;

          if (isExhaustionContext(lastFeat || bridge?.getRawAsset?.(sym) || lastCandle, this.exhaustionWindowBars)) {
            this.lastSkippedExhaustion += 1;
            continue;
          }

          const isQualified = Boolean(
            opt?.ok &&
            lv &&
            plan &&
            (lv.scoreLong || 0) >= this.cfg.minScoreAPlus &&
            (lv.directTrigger || (lv.scoreLong || 0) >= 80)
          );

          if (!isQualified) continue;

          const lastHitTs = this.lastTriggeredMap.get(sym) || 0;
          if (Date.now() - lastHitTs < this.cfg.dedupeWindowMs) {
            this.lastSkippedCooldown += 1;
            continue;
          }

          const equityRef = Number(bridge?.getEquity?.()) || 10000;
          const indicativeQty = calcIndicativeQty(plan, equityRef);

          this.lastTriggeredMap.set(sym, Date.now());
          const hit = {
            id: `${sym}_${Date.now()}`,
            cycleNumber: this.cycleCount,
            symbol: sym,
            tf,
            score: lv.scoreLong,
            isAPlus: Boolean(lv.isAPlus),
            directTrigger: Boolean(lv.directTrigger),
            exhaustionWindowBars: this.exhaustionWindowBars,
            strategyName: lv.strategyName,
            reasons: lv.reasons || [],
            plan,
            indicativeQty,
            formattedSummary: '',
            ts: Date.now()
          };
          hit.formattedSummary = formatHitSummaryLine(hit);

          foundSignals.push(hit);
          this.recentHits.unshift(hit);
          if (this.recentHits.length > MAX_RECENT_HITS) this.recentHits.pop();
          this._pushAudit(`🚀 ${sym} (${plan.side} · Score ${lv.scoreLong} · Q:${indicativeQty})`, 'ok');

          // Dispara evento para futura conexão com Telegram (Etapa 3)
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('eq2:auto-signal', { detail: hit }));
          }

          // Aciona o Paper Bot respeitando o Guardião de Risco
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
          this._pushAudit(
            `Ciclo #${this.cycleCount} ${tf.toUpperCase()} (${(this.lastCycleDurationMs / 1000).toFixed(1)}s): ${this.lastEvaluatedCount} pares, nenhum A+ (≥${this.cfg.minScoreAPlus}).`,
            'info'
          );
        }

        if (manual) {
          if (foundSignals.length) {
            bridge?.toast?.(`🤖 Radar Loop: ${foundSignals.length} sinal(is) A+ encontrado(s)!`, 'success');
          } else {
            bridge?.toast?.(`🤖 Radar Loop varreu ${this.lastEvaluatedCount} moedas: nenhum sinal A+ (≥${this.cfg.minScoreAPlus}) agora.`, 'info');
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

  return {
    VERSION: '2.1.0-loop',
    DEFAULT_LOOP_CFG,
    DEFAULT_EXHAUSTION_WINDOW_BARS,
    AutoScannerLoopController,
    isExhaustionContext,
    calcIndicativeQty,
    formatHitSummaryLine
  };
});

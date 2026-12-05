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

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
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
      this.timerId = null;
      this.runningCycle = false;
      this.lastRunTs = 0;
      this.lastTriggeredMap = new Map(); // symbol -> timestamp
      this.recentHits = [];
    }

    getStateSummary() {
      return {
        ...this.cfg,
        runningCycle: this.runningCycle,
        lastRunTs: this.lastRunTs,
        recentHits: this.recentHits.slice(0, 8)
      };
    }

    updateConfig(partial) {
      this.cfg = { ...this.cfg, ...partial };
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
        this.runCycleNow(true);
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

      // Prioriza moedas com maior score de Ignição Pura no snapshot atual do eAssets
      const rankedFromSnap = validAssets
        .filter((a) => a && a.symbol && a.symbol !== 'BTCUSDT' && !a.isExhausted)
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
        return [];
      }
      if (this.runningCycle) return [];

      const bridge = this.getBridge();
      this.runningCycle = true;
      this.lastRunTs = Date.now();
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

        for (const sym of candidates) {
          const [klRaw, oiRaw, lsrRaw] = await Promise.all([
            fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${lim}`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=120`),
            fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=120`)
          ]);
          if (!Array.isArray(klRaw) || klRaw.length < 40) continue;

          const candles = klRaw.map(mapKline);
          const oiPoints = Array.isArray(oiRaw)
            ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value))
            : [];
          const lsrPoints = Array.isArray(lsrRaw)
            ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value))
            : [];

          const opt = engine.runFullOptimization({
            symbol: sym,
            tf,
            mode: 'IGNITION_LONG',
            candles,
            btcCandles: sym === 'BTCUSDT' ? candles : btcCandles,
            oiPoints,
            lsrPoints,
            fundingRate: bridge?.getFundingRate?.(sym) ?? null,
            eassetsSnapshot: bridge?.getRawAsset?.(sym) || null,
            savedDnaSpecs: savedDna
          });

          const lv = opt?.liveStatus;
          const plan = lv?.livePlan || lv?.tacticalPlan;
          const isQualified = Boolean(
            opt?.ok &&
            lv &&
            plan &&
            (lv.scoreLong || 0) >= this.cfg.minScoreAPlus &&
            (lv.directTrigger || (lv.scoreLong || 0) >= 80)
          );

          if (!isQualified) continue;

          const lastHitTs = this.lastTriggeredMap.get(sym) || 0;
          if (Date.now() - lastHitTs < this.cfg.dedupeWindowMs) continue;

          this.lastTriggeredMap.set(sym, Date.now());
          const hit = {
            id: `${sym}_${Date.now()}`,
            symbol: sym,
            tf,
            score: lv.scoreLong,
            isAPlus: Boolean(lv.isAPlus),
            directTrigger: Boolean(lv.directTrigger),
            strategyName: lv.strategyName,
            reasons: lv.reasons || [],
            plan,
            ts: Date.now()
          };
          foundSignals.push(hit);
          this.recentHits.unshift(hit);
          if (this.recentHits.length > 25) this.recentHits.pop();

          // Dispara evento para futura conexão com Telegram (Etapa 3)
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('eq2:auto-signal', { detail: hit }));
          }

          // Aciona o Paper Bot respeitando o Guardião de Risco
          if (this.cfg.autoOpenPaperBot && typeof bridge?.dispatchToPaperBot === 'function') {
            bridge.dispatchToPaperBot(hit);
          }
        }

        if (manual) {
          if (foundSignals.length) {
            bridge?.toast?.(`🤖 Radar Loop: ${foundSignals.length} sinal(is) A+ encontrado(s)!`, 'success');
          } else {
            bridge?.toast?.(`🤖 Radar Loop varreu ${candidates.length} moedas: nenhum sinal A+ (≥${this.cfg.minScoreAPlus}) agora.`, 'info');
          }
        }

        return foundSignals;
      } finally {
        this.runningCycle = false;
        this._notifyUi();
      }
    }
  }

  return {
    VERSION: '2.0.0-loop',
    DEFAULT_LOOP_CFG,
    AutoScannerLoopController
  };
});

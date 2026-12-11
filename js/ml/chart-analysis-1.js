(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartAnalysis1 = function (__eqDeps) {

async function runAiAnalysis(openSidebarOnMobile = false) {
      if (!(0, __eqDeps.isFreshEngineLoaded)()) {
        await (0, __eqDeps.ensureBacktestEngine)(true);
      }
      let eng = window.EncryptosBacktestEngine;
      if (!eng || typeof eng.runFullOptimization !== 'function') {
        (0, __eqDeps.showToast)('⚠️ Motor js/strategy/backtest-engine.js não carregado.', 'err');
        return;
      }
      if (__eqDeps.STATE.candles.length < 35) {
        (0, __eqDeps.showToast)('Aguarde o carregamento das velas para rodar a IA.', 'info');
        return;
      }

      const coinEas = __eqDeps.STATE.eassetsMap[__eqDeps.STATE.symbol] || window.EncryptosCloudSync?.getCoinSnapshot?.(__eqDeps.STATE.symbol) || null;
      const tlRows = __eqDeps.STATE.timelineMap[__eqDeps.STATE.symbol] || window.EncryptosCloudSync?.getCoinTimeline?.(__eqDeps.STATE.symbol) || [];
      const runPayload = {
        symbol: __eqDeps.STATE.symbol,
        tf: __eqDeps.STATE.tf,
        mode: __eqDeps.STATE.aiMode,
        candles: __eqDeps.STATE.candles,
        btcCandles: __eqDeps.STATE.symbol === 'BTCUSDT' ? __eqDeps.STATE.candles : __eqDeps.STATE.btcCandles,
        oiPoints: __eqDeps.STATE.oiPoints,
        lsrPoints: __eqDeps.STATE.lsrPoints,
        fundingRate: __eqDeps.STATE.fundingRate,
        eassetsSnapshot: coinEas,
        timelineRows: tlRows,
        walls: __eqDeps.STATE.walls,
        eqhEql: __eqDeps.STATE.eqhEql,
        config: {
          leverage: __eqDeps.STATE.aiLeverage,
          stopMode: __eqDeps.STATE.aiStopMode,
          stopFixedPct: __eqDeps.STATE.aiStopFixedPct,
          beTriggerPct: __eqDeps.STATE.aiBeTriggerPct
        },
        forceStrategyId: __eqDeps.STATE.aiSelectedStratId || undefined,
        autoRefinePerCoin: !__eqDeps.STATE.aiSelectedStratId,
        respectPanelMaster: false
      };

      let opt = null;
      try {
        opt = eng.runFullOptimization(runPayload);
      } catch (firstErr) {
        // Se o Safari iOS serviu v4.0.0 do cache, força download limpo com timestamp e reexecuta na hora
        await (0, __eqDeps.ensureBacktestEngine)(true);
        eng = window.EncryptosBacktestEngine;
        try {
          opt = eng.runFullOptimization(runPayload);
        } catch (err) {
          (0, __eqDeps.showToast)(`⚠️ Erro IA [v${eng?.VERSION || '?'}]: ${err?.message || firstErr?.message || 'falha interna'}`, 'err');
          return;
        }
      }

      if (!opt || !opt.ok || !opt.best) {
        (0, __eqDeps.showToast)(opt?.reason || 'Sem sinais suficientes nesta janela.', 'err');
        return;
      }

      __eqDeps.STATE.aiOptResult = opt;
      __eqDeps.STATE.aiStrategies = opt.strategies || [];
      __eqDeps.STATE.aiSelectedStratId = opt.best.id;
      __eqDeps.STATE.aiSignals = opt.best.signals || [];
      __eqDeps.STATE.aiStats = opt.best.stats;
      __eqDeps.STATE.aiCurrent = opt.liveStatus;
      __eqDeps.STATE.aiAnalyzed = true;
      __eqDeps.STATE.showAi = true;

      (0, __eqDeps.syncAiToggleButton)();
      (0, __eqDeps.applyChartMarkers)();
      (0, __eqDeps.renderAiPriceLines)();
      (0, __eqDeps.renderAiSidebar)();

      const pill = document.getElementById('ai-verdict-pill');
      if (pill && __eqDeps.STATE.aiCurrent) {
        pill.classList.remove('hidden');
        pill.textContent = `${__eqDeps.STATE.aiCurrent.directTrigger ? '🚀 GATILHO ATIVO' : __eqDeps.STATE.aiCurrent.decisionZone?.label || '🤖 IA'} • Score ${__eqDeps.STATE.aiCurrent.scoreLong}/100 • Win ${__eqDeps.STATE.aiStats.winRate}%`;
      }

      if (openSidebarOnMobile) (0, __eqDeps.activateSidebarTab)('ai', false);
      window.dispatchEvent(new CustomEvent('eq:chart-context-updated'));
      (0, __eqDeps.showToast)(`🤖 IA (${__eqDeps.STATE.tf.toUpperCase()}): Win ${__eqDeps.STATE.aiStats.winRate}% · Líq ${(0, __eqDeps.fmtSigned)(__eqDeps.STATE.aiStats.netReturnPct, 1, '%')} · OOS ${(0, __eqDeps.fmtSigned)(__eqDeps.STATE.aiStats.oosNetPct, 1, '%')}`, 'ok');
    }

    return { runAiAnalysis };
  };
})(window);

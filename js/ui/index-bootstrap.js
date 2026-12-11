(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalBoot = function (__eqDeps) {

async function boot() {
      (0, __eqDeps.loadRiskState)();
      document.getElementById('btnOpenCacheModal')?.addEventListener('click', () => {
        (0, __eqDeps.renderCacheModalList)();
        document.getElementById('cacheModal')?.classList.remove('hidden');
      });

      (0, __eqDeps.syncLiveFundingRates)();
      (0, __eqDeps.initAutoLoopBridge)();
      (0, __eqDeps.syncGlobalMasterStrategyBanner)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      window.checkPendingExternalOrder(false);
      window.addEventListener('storage', (ev) => {
        if (ev.key === __eqDeps.PENDING_ORDER_KEY) window.checkPendingExternalOrder(false);
        if (ev.key === 'eq_active_panel_strategy_v1' || ev.key === 'eq_tv_saved_dna_v1') (0, __eqDeps.syncGlobalMasterStrategyBanner)();
      });
      window.addEventListener('eq:panel-master-changed', __eqDeps.syncGlobalMasterStrategyBanner);

      const saved = await (0, __eqDeps.listSnapshotsFromDb)();
      if (saved.length && saved[0].rawJson) {
        await (0, __eqDeps.parseAndIngestRawText)(saved[0].rawJson, `Cache: ${saved[0].source}`, false);
      } else {
        window.loadDemoSnapshot();
      }
    }

    return { boot };
  };
})(window);

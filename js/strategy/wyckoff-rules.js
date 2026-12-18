(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalWyckoff = function (__eqDeps) {
    function scoreAssetFourPillars(sym, raw, prevSummary) {
      const shared = root.EncryptosFourPillarRadar;
      if (!shared || typeof shared.scoreAssetFourPillars !== 'function') {
        throw new Error('EncryptosFourPillarRadar precisa ser carregado antes do terminalWyckoff.');
      }
      return shared.scoreAssetFourPillars(sym, raw, prevSummary, {
        livePrice: __eqDeps.state.livePrices[sym] || 0,
        fundingRate: __eqDeps.state.liveFundingMap[sym]?.rate ?? null
      });
    }
    return { scoreAssetFourPillars };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

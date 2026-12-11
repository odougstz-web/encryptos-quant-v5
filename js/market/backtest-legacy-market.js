(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyMarket = function (__eqDeps) {

async function fetchBinanceLiveTopVolume() {
      const batchMax = Number(document.getElementById('sel-batch-size')?.value) || 20;
      (0, __eqDeps.showToast)(`📡 Buscando Top ${batchMax} pares de maior giro 24h na Binance USD-M...`, 'info');
      const tickers = await (0, __eqDeps.fetchJson)('https://fapi.binance.com/fapi/v1/ticker/24hr');
      if (!Array.isArray(tickers)) {
        (0, __eqDeps.showToast)('Não foi possível consultar a lista 24h da Binance.', 'err');
        return;
      }
      const top = tickers
        .filter((t) => t.symbol && t.symbol.endsWith('USDT') && !t.symbol.includes('_'))
        .sort((a, b) => parseFloat(b.quoteVolume || 0) - parseFloat(a.quoteVolume || 0))
        .slice(0, batchMax)
        .map((t) => (0, __eqDeps.normSym)(t.symbol));

      if (top.length) {
        __eqDeps.STATE.userEditedSymbols = true;
        document.getElementById('symbols-input').value = top.join(', ');
        (0, __eqDeps.renderBasketPreviewChips)();
        (0, __eqDeps.showToast)(`✅ Top ${top.length} pares de maior giro 24h carregados da Binance!`, 'ok');
      }
    }

async function syncLiveFundingMap() {
      const arr = await (0, __eqDeps.fetchJson)('https://fapi.binance.com/fapi/v1/premiumIndex');
      if (!Array.isArray(arr)) return;
      for (const it of arr) {
        if (it && it.symbol && it.lastFundingRate !== undefined) {
          __eqDeps.STATE.liveFundingMap[(0, __eqDeps.normSym)(it.symbol)] = parseFloat(it.lastFundingRate);
        }
      }
    }

function mapKline(k) {
      return {
        time: Math.floor(Number(k[0]) / 1000),
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4]),
        trades: Number(k[8]) || 0,
        takerBuyVol: parseFloat(k[10]) || parseFloat(k[7]) * 0.5
      };
    }

    return { fetchBinanceLiveTopVolume, syncLiveFundingMap, mapKline };
  };
})(window);

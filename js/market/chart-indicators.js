(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartIndicators = function (__eqDeps) {

function isFreshEngineLoaded() {
      if (!(0, __eqDeps.isEngineValid)()) return false;
      const ver = String(window.EncryptosBacktestEngine.VERSION || '');
      if (ver.includes('inline') || ver === '4.0.0' || ver.startsWith('3.')) return false;
      return true;
    }

async function ensureBacktestEngine(forceBust = false) {
      if (!forceBust && (0, __eqDeps.isFreshEngineLoaded)()) {
        (0, __eqDeps.updateEngineStatusBadge)(true, window.EncryptosBacktestEngine.VERSION);
        return true;
      }
      const ok = await (0, __eqDeps.loadEngineScriptOnce)(`./js/strategy/backtest-engine.js?v=4.0.1&nocache=${Date.now()}`, 3200);
      if (ok && (0, __eqDeps.isEngineValid)() && !String(window.EncryptosBacktestEngine.VERSION || '').includes('inline')) {
        window.EncryptosRealML?.hookEngine?.();
        (0, __eqDeps.updateEngineStatusBadge)(true, window.EncryptosBacktestEngine.VERSION);
        return true;
      }
      if (!(0, __eqDeps.isEngineValid)()) (0, __eqDeps.installInlineFallbackEngine)();
      (0, __eqDeps.updateEngineStatusBadge)((0, __eqDeps.isEngineValid)(), window.EncryptosBacktestEngine?.VERSION);
      return (0, __eqDeps.isEngineValid)();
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
        takerBuyVol: parseFloat(k[10]) || (parseFloat(k[7]) || 0) * 0.5
      };
    }

function calcEma(candles, period) {
      if (!candles || !candles.length) return [];
      const k = 2 / (period + 1);
      const len = candles.length;
      const out = new Array(len);
      let ema = candles[0].close;
      for (let i = 0; i < len; i++) {
        ema = i === 0 ? candles[i].close : candles[i].close * k + ema * (1 - k);
        out[i] = { time: candles[i].time, value: Number(ema.toPrecision(7)) };
      }
      return out;
    }

function renderEmaOverlay() {
      if (!__eqDeps.STATE.ema9Series || !__eqDeps.STATE.ema21Series) return;
      if (!__eqDeps.STATE.showEma || __eqDeps.STATE.candles.length < 5) {
        __eqDeps.STATE.ema9Series.setData([]);
        __eqDeps.STATE.ema21Series.setData([]);
        return;
      }
      __eqDeps.STATE.ema9Series.setData((0, __eqDeps.calcEma)(__eqDeps.STATE.candles, 9));
      __eqDeps.STATE.ema21Series.setData((0, __eqDeps.calcEma)(__eqDeps.STATE.candles, 21));
    }

function updateOhlcLegend(bar) {
      const symTxt = `${__eqDeps.STATE.symbol} • ${__eqDeps.STATE.tf.toUpperCase()}`;
      if (__eqDeps.DOM.legSym && __eqDeps.PERF.lastLegSymTxt !== symTxt) {
        __eqDeps.PERF.lastLegSymTxt = symTxt;
        __eqDeps.DOM.legSym.textContent = symTxt;
      }
      if (!bar || !__eqDeps.DOM.legO) return;
      const pctBar = ((bar.close - bar.open) / Math.max(1e-9, bar.open)) * 100;
      if (__eqDeps.DOM.legOhlc) {
        __eqDeps.DOM.legOhlc.className = (0, __eqDeps.signedToneText)(pctBar, 1.5, 0.05, -0.05, -1.5);
      }
      __eqDeps.DOM.legO.textContent = (0, __eqDeps.fmtPrice)(bar.open);
      __eqDeps.DOM.legH.textContent = (0, __eqDeps.fmtPrice)(bar.high);
      __eqDeps.DOM.legL.textContent = (0, __eqDeps.fmtPrice)(bar.low);
      __eqDeps.DOM.legC.textContent = (0, __eqDeps.fmtPrice)(bar.close);
    }

function updateHeaderPrice() {
      const len = __eqDeps.STATE.candles.length;
      if (!len) return;
      const last = __eqDeps.STATE.candles[len - 1];
      const ref = __eqDeps.STATE.candles[Math.max(0, len - 25)].open || last.open;
      const pct = ((last.close - ref) / Math.max(1e-9, ref)) * 100;
      const pTxt = '$' + (0, __eqDeps.fmtPrice)(last.close);
      const cTxt = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;

      if (__eqDeps.DOM.hdrPrice && __eqDeps.PERF.lastHdrPriceTxt !== pTxt) {
        __eqDeps.PERF.lastHdrPriceTxt = pTxt;
        __eqDeps.DOM.hdrPrice.textContent = pTxt;
      }
      if (__eqDeps.DOM.hdrChg && __eqDeps.PERF.lastHdrChgTxt !== cTxt) {
        __eqDeps.PERF.lastHdrChgTxt = cTxt;
        __eqDeps.DOM.hdrChg.textContent = cTxt;
        __eqDeps.DOM.hdrChg.className = `text-[10px] font-bold ${(0, __eqDeps.signedToneText)(pct, 4.0, 0.2, -0.2, -3.5)}`;
      }
    }

    return { isFreshEngineLoaded, ensureBacktestEngine, mapKline, calcEma, renderEmaOverlay, updateOhlcLegend, updateHeaderPrice };
  };
})(window);

(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.wyckoffOverlay = function (__eqDeps) {

function detectEqhEql(candles) {
      if (!candles || candles.length < 20) return { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 };
      const slice = candles.slice(-90);
      const cur = slice[slice.length - 1].close;
      const highs = [], lows = [];
      for (let i = 2; i < slice.length - 2; i++) {
        const c = slice[i];
        if (c.high >= slice[i - 1].high && c.high >= slice[i + 1].high && c.high >= slice[i - 2].high && c.high >= slice[i + 2].high) highs.push(c.high);
        if (c.low <= slice[i - 1].low && c.low <= slice[i + 1].low && c.low <= slice[i - 2].low && c.low <= slice[i + 2].low) lows.push(c.low);
      }
      let eqHigh = null, eqHighTouches = 0;
      for (const h of highs) {
        if (h < cur * 0.998) continue;
        const cl = highs.filter((x) => Math.abs(x - h) / h <= 0.0014);
        if (cl.length >= 2 && cl.length > eqHighTouches) {
          eqHighTouches = cl.length;
          eqHigh = cl.reduce((a, b) => a + b, 0) / cl.length;
        }
      }
      let eqLow = null, eqLowTouches = 0;
      for (const l of lows) {
        if (l > cur * 1.002) continue;
        const cl = lows.filter((x) => Math.abs(x - l) / l <= 0.0014);
        if (cl.length >= 2 && cl.length > eqLowTouches) {
          eqLowTouches = cl.length;
          eqLow = cl.reduce((a, b) => a + b, 0) / cl.length;
        }
      }
      return { eqHigh, eqLow, eqHighTouches, eqLowTouches };
    }

function renderWyckoffOverlay() {
      if (!__eqDeps.STATE.candleSeries) return;
      __eqDeps.STATE.wyckoffLines.forEach((l) => { try { __eqDeps.STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      __eqDeps.STATE.wyckoffLines = [];
      __eqDeps.STATE.markers = [];

      if (__eqDeps.STATE.candles.length >= 25) {
        __eqDeps.STATE.eqhEql = (0, __eqDeps.detectEqhEql)(__eqDeps.STATE.candles);
        const boxSlice = __eqDeps.STATE.candles.slice(-48, -3);
        __eqDeps.STATE.wyckoffBox = {
          high: Math.max(...boxSlice.map((x) => x.high)),
          low: Math.min(...boxSlice.map((x) => x.low))
        };
      }

      if (!__eqDeps.STATE.showWyckoff || __eqDeps.STATE.candles.length < 25) {
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.renderSignalsSidebar)();
        return;
      }

      const c = __eqDeps.STATE.candles;
      const markers = [];
      for (let i = 18; i < c.length; i++) {
        const cur = c[i];
        const prev = c.slice(i - 18, i);
        const localHigh = Math.max(...prev.map((x) => x.high));
        const localLow = Math.min(...prev.map((x) => x.low));
        const avgVol = prev.reduce((acc, x) => acc + x.volume, 0) / prev.length;
        const body = Math.abs(cur.close - cur.open) || (cur.high - cur.low) * 0.1;
        const lowerWick = Math.min(cur.open, cur.close) - cur.low;
        const upperWick = cur.high - Math.max(cur.open, cur.close);

        if (cur.low < localLow && cur.close > localLow && lowerWick > body * 0.75) {
          markers.push({ time: cur.time, position: 'belowBar', color: '#00ff88', shape: 'arrowUp', text: 'SPRING', price: cur.low });
        } else if (cur.high > localHigh && cur.close < localHigh && upperWick > body * 0.75) {
          markers.push({ time: cur.time, position: 'aboveBar', color: '#ff1e42', shape: 'arrowDown', text: 'UTAD', price: cur.high });
        } else if (cur.close > localHigh && cur.close > cur.open && cur.volume > avgVol * 1.6) {
          markers.push({ time: cur.time, position: 'belowBar', color: '#22c55e', shape: 'arrowUp', text: 'SOS', price: cur.close });
        } else if (cur.close < localLow && cur.close < cur.open && cur.volume > avgVol * 1.6) {
          markers.push({ time: cur.time, position: 'aboveBar', color: '#f97316', shape: 'arrowDown', text: 'SOW', price: cur.close });
        }
      }

      __eqDeps.STATE.markers = markers.slice(-24);
      __eqDeps.STATE.wyckoffLines.push(
        __eqDeps.STATE.candleSeries.createPriceLine({ price: __eqDeps.STATE.wyckoffBox.high, color: '#a1a1aa', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: 'Topo Caixa' }),
        __eqDeps.STATE.candleSeries.createPriceLine({ price: __eqDeps.STATE.wyckoffBox.low, color: '#a1a1aa', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: 'Fundo Caixa' })
      );
      if (__eqDeps.STATE.eqhEql.eqHigh) {
        __eqDeps.STATE.wyckoffLines.push(__eqDeps.STATE.candleSeries.createPriceLine({ price: __eqDeps.STATE.eqhEql.eqHigh, color: '#f97316', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `EQH (${__eqDeps.STATE.eqhEql.eqHighTouches}x)` }));
      }
      if (__eqDeps.STATE.eqhEql.eqLow) {
        __eqDeps.STATE.wyckoffLines.push(__eqDeps.STATE.candleSeries.createPriceLine({ price: __eqDeps.STATE.eqhEql.eqLow, color: '#f97316', lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `EQL (${__eqDeps.STATE.eqhEql.eqLowTouches}x)` }));
      }
      (0, __eqDeps.applyChartMarkers)();
      (0, __eqDeps.renderSignalsSidebar)();
    }

    return { detectEqhEql, renderWyckoffOverlay };
  };
})(window);

(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartSetup = function (__eqDeps) {

function syncChartDimensionsNow() {
      const stage = __eqDeps.DOM.stage || __eqDeps.DOM.mount?.parentElement;
      if (!stage || !__eqDeps.STATE.chart) return;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (w > 0 && h > 0 && (w !== __eqDeps.PERF.chartW || h !== __eqDeps.PERF.chartH)) {
        __eqDeps.PERF.chartW = w;
        __eqDeps.PERF.chartH = h;
        __eqDeps.STATE.chart.applyOptions({ width: w, height: h });
        if (__eqDeps.STATE.subCharts.size > 0) {
          const wrapW = document.getElementById('eassets-subpanes-wrap')?.clientWidth || w;
          __eqDeps.STATE.subCharts.forEach((entry) => {
            try { entry.chart.applyOptions({ width: Math.max(260, wrapW) }); } catch (_) {}
          });
        }
        (0, __eqDeps.drawHeatmapOverlay)();
      }
      (0, __eqDeps.scheduleFlowDraw)();
    }

function scheduleChartResize() {
      if (__eqDeps.PERF.resizeRaf) cancelAnimationFrame(__eqDeps.PERF.resizeRaf);
      __eqDeps.PERF.resizeRaf = requestAnimationFrame(() => {
        __eqDeps.PERF.resizeRaf = 0;
        (0, __eqDeps.syncChartDimensionsNow)();
      });
    }

function initChart() {
      const mountEl = __eqDeps.DOM.mount || document.getElementById('tv-chart-mount');
      if (!mountEl || !window.LightweightCharts) return;

      const stage = __eqDeps.DOM.stage || mountEl.parentElement;
      const initW = Math.max(300, stage.clientWidth || window.innerWidth);
      const initH = Math.max(200, stage.clientHeight || 380);
      __eqDeps.PERF.chartW = initW;
      __eqDeps.PERF.chartH = initH;

      __eqDeps.STATE.chart = window.LightweightCharts.createChart(mountEl, {
        width: initW,
        height: initH,
        layout: {
          background: { color: '#070709' },
          textColor: '#8a8a95',
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: 10.5
        },
        grid: {
          vertLines: { color: 'rgba(42, 44, 49, 0.55)' },
          horzLines: { color: 'rgba(42, 44, 49, 0.55)' }
        },
        crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
        rightPriceScale: {
          borderColor: '#232329',
          autoScale: __eqDeps.STATE.autoSnap,
          scaleMargins: { top: 0.10, bottom: 0.18 }
        },
        localization: { timeFormatter: root.EncryptosChartTime.timeFormatter },
        timeScale: {
          tickMarkFormatter: root.EncryptosChartTime.tickMarkFormatter,
          borderColor: '#232329',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 7
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true
        },
        handleScale: {
          axisPressedMouseMove: { time: true, price: true },
          mouseWheel: true,
          pinch: true
        }
      });

      __eqDeps.STATE.candleSeries = __eqDeps.STATE.chart.addCandlestickSeries({
        priceFormat: { type: "custom", minMove: 1e-12, formatter: __eqDeps.fmtPrice },
        upColor: '#00ff88',
        downColor: '#ff1e42',
        borderVisible: false,
        wickUpColor: '#00ff88',
        wickDownColor: '#ff1e42'
      });

      __eqDeps.STATE.volumeSeries = __eqDeps.STATE.chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: ''
      });
      __eqDeps.STATE.volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.84, bottom: 0 }
      });

      __eqDeps.STATE.ema9Series = __eqDeps.STATE.chart.addLineSeries({
        color: '#e4e4e7',
        lineWidth: 1.2,
        priceLineVisible: false,
        lastValueVisible: false
      });

      __eqDeps.STATE.ema21Series = __eqDeps.STATE.chart.addLineSeries({
        color: '#71717a',
        lineWidth: 1.2,
        priceLineVisible: false,
        lastValueVisible: false
      });

      __eqDeps.STATE.chart.subscribeCrosshairMove((param) => {
        const t = param && param.time ? Number(param.time) : null;
        if (t === __eqDeps.PERF.lastHoverTime) return;
        __eqDeps.PERF.lastHoverTime = t;

        window.dispatchEvent(new CustomEvent('eq:main-chart-hover', { detail: param || null }));
        if (!t) {
          const last = __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1];
          if (last) (0, __eqDeps.updateOhlcLegend)(last);
          return;
        }
        const bar = param.seriesData.get(__eqDeps.STATE.candleSeries);
        if (bar) (0, __eqDeps.updateOhlcLegend)(bar);
        (0, __eqDeps.updateSubPanesReadoutAtTime)(t);
      });

      __eqDeps.STATE.chart.subscribeClick((param) => {
        if (!param || !param.time) return;
        window.dispatchEvent(new CustomEvent('eq:main-chart-click', { detail: param }));
        const mlPanelVisible = !document.getElementById('side-panel-ml')?.classList.contains('hidden');
        if (__eqDeps.STATE.mlClickMode || mlPanelVisible) {
          (0, __eqDeps.inspectCandleForMl)(Number(param.time));
        }
      });

      __eqDeps.STATE.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        (0, __eqDeps.scheduleHeatmapDraw)();
        (0, __eqDeps.scheduleFlowDraw)();
        window.dispatchEvent(new CustomEvent('eq:main-chart-range-changed', { detail: { range: range || null } }));
        if (__eqDeps.STATE.isSyncingRange || !range || !__eqDeps.STATE.subCharts.size) return;
        if (__eqDeps.PERF.rangeRaf) cancelAnimationFrame(__eqDeps.PERF.rangeRaf);
        __eqDeps.PERF.rangeRaf = requestAnimationFrame(() => {
          __eqDeps.PERF.rangeRaf = 0;
          __eqDeps.STATE.isSyncingRange = true;
          __eqDeps.STATE.subCharts.forEach((entry) => {
            try { entry.chart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          });
          __eqDeps.STATE.isSyncingRange = false;
        });
      });

      mountEl.addEventListener('wheel', __eqDeps.scheduleHeatmapDraw, { passive: true });
      mountEl.addEventListener('pointermove', (ev) => {
        if (ev.buttons > 0) (0, __eqDeps.scheduleHeatmapDraw)();
      }, { passive: true });
      mountEl.addEventListener('touchmove', __eqDeps.scheduleHeatmapDraw, { passive: true });

      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(__eqDeps.scheduleChartResize).observe(stage);
      }
    }

    return { syncChartDimensionsNow, scheduleChartResize, initChart };
  };
})(window);

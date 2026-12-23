(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.indicatorView = function (__eqDeps) {

function renderEassetsChartOverlay() {
      const hud = document.getElementById('eassets-chart-hud');
      if (!hud) return;
      if (!__eqDeps.STATE.showHud || !__eqDeps.STATE.candles.length) { hud.classList.add('hidden'); return; }
      const pills = [];
      for (const m of __eqDeps.EASSETS_METRICS) {
        if (!__eqDeps.STATE.eassetsToggles[m.key]) continue;
        const arr = __eqDeps.STATE.computedSeries[m.key]?.data || [];
        const last = arr[arr.length - 1];
        if (!last) continue;
        const valTxt = m.key === 'oi' ? (0, __eqDeps.fmtUsd)(last.value) : Number(last.value).toFixed(m.key === 'lsr' ? 2 : 1);
        pills.push(`<span class="px-2 py-0.5 rounded-lg border bg-terminal-900/90 border-terminal-700 text-[#a1a1aa] backdrop-blur-md">${m.label}: <strong class="text-white">${valTxt}</strong></span>`);
      }
      if (!pills.length) { hud.classList.add('hidden'); return; }
      hud.classList.remove('hidden');
      hud.innerHTML = `<div class="flex flex-wrap gap-1">${pills.join('')}</div>`;
    }

function renderIndicatorSubPanes() {
      const wrap = document.getElementById('eassets-subpanes-wrap');
      if (!wrap) return;
      __eqDeps.STATE.subCharts.forEach((entry) => { try { entry.chart.remove(); } catch (_) {} });
      __eqDeps.STATE.subCharts.clear();
      wrap.innerHTML = '';

      if (!__eqDeps.STATE.showSubPanes || !__eqDeps.STATE.candles.length || !window.LightweightCharts) {
        wrap.classList.add('hidden');
        return;
      }

      const activeMetrics = __eqDeps.EASSETS_METRICS.filter((m) =>
        __eqDeps.STATE.eassetsToggles[m.key] && (__eqDeps.STATE.computedSeries[m.key]?.data?.length || 0) >= 3
      );
      if (!activeMetrics.length) { wrap.classList.add('hidden'); return; }

      wrap.classList.remove('hidden');
      const mainRange = __eqDeps.STATE.chart?.timeScale().getVisibleLogicalRange();

      for (const m of activeMetrics) {
        const serData = (0, __eqDeps.sanitizeSeriesData)(__eqDeps.STATE.computedSeries[m.key].data);
        const lastVal = serData[serData.length - 1]?.value;
        const row = document.createElement('div');
        row.className = 'relative w-full h-[64px] bg-terminal-950';
        row.innerHTML = `
          <div class="pointer-events-none absolute top-1 left-3 z-10 flex items-center gap-2 font-mono text-[10px]">
            <span class="font-bold text-[#8a8a95]">${m.label}</span>
            <strong id="sub-readout-${m.key}" style="color:${m.lineCol}">${lastVal !== undefined ? (m.key === 'oi' ? (0, __eqDeps.fmtUsd)(lastVal) : Number(lastVal).toFixed(2)) : '--'}</strong>
          </div>
          <div class="sub-mount w-full h-full"></div>
        `;
        wrap.appendChild(row);

        const mount = row.querySelector('.sub-mount');
        const subChart = window.LightweightCharts.createChart(mount, {
          width: Math.max(280, wrap.clientWidth || window.innerWidth),
          height: 64,
          layout: { background: { color: '#050506' }, textColor: '#8a8a95', fontFamily: '"JetBrains Mono", monospace', fontSize: 9 },
          grid: { vertLines: { color: 'rgba(35, 35, 41, 0.30)' }, horzLines: { color: 'rgba(35, 35, 41, 0.30)' } },
          rightPriceScale: { borderColor: '#232329', scaleMargins: { top: 0.18, bottom: 0.15 } },
          localization: { timeFormatter: root.EncryptosChartTime.timeFormatter },
          timeScale: { visible: false, tickMarkFormatter: root.EncryptosChartTime.tickMarkFormatter },
          crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal }
        });

        const line = subChart.addLineSeries({
          color: m.lineCol || '#d4d4d8',
          lineWidth: 1.5,
          priceLineVisible: false,
          lastValueVisible: true
        });
        line.setData(serData);
        if (mainRange) { try { subChart.timeScale().setVisibleLogicalRange(mainRange); } catch (_) {} }

        const valMap = new Map();
        for (const pt of serData) valMap.set(pt.time, m.key === 'oi' ? (0, __eqDeps.fmtUsd)(pt.value) : Number(pt.value).toFixed(2));
        __eqDeps.STATE.subCharts.set(m.key, { chart: subChart, series: line, valMap, rdEl: row.querySelector(`#sub-readout-${m.key}`) });
      }
    }

    return { renderEassetsChartOverlay, renderIndicatorSubPanes };
  };
})(window);

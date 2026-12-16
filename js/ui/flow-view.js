(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.flowView = function (__eqDeps) {

function renderAiPriceLines() {
      if (!__eqDeps.STATE.aiAnalyzed || !__eqDeps.STATE.showAi) {
        (0, __eqDeps.clearAiPriceLines)();
        return;
      }
      const plan = __eqDeps.STATE.aiCurrent?.livePlan || __eqDeps.STATE.aiCurrent?.tacticalPlan;
      (0, __eqDeps.plotCustomPlanLines)(plan, Boolean(__eqDeps.STATE.aiCurrent?.livePlan), __eqDeps.STATE.aiCurrent?.decisionZone);

      if (__eqDeps.STATE.candleSeries && Number.isFinite(__eqDeps.STATE.aiCurrent?.recommendedStepStop)) {
        const isVac = Boolean(__eqDeps.STATE.aiCurrent?.liquidityVacuumTop);
        __eqDeps.STATE.aiLines.push(__eqDeps.STATE.candleSeries.createPriceLine({
          price: __eqDeps.STATE.aiCurrent.recommendedStepStop,
          color: isVac ? '#ff1e42' : '#00ff88',
          lineWidth: 2,
          lineStyle: window.LightweightCharts.LineStyle.Solid,
          axisLabelVisible: true,
          title: isVac ? '🕳️ TRAVA VÁCUO (SUBIR STOP!)' : '🪜 STOP ESCADA PÓS-LIMPEZA'
        }));
      }
    }

function updateSubPanesReadoutAtTime(t) {
      __eqDeps.STATE.subCharts.forEach((entry) => {
        if (entry.rdEl && entry.valMap.has(t)) entry.rdEl.textContent = entry.valMap.get(t);
      });
    }

function scheduleFlowDraw() {
      if (__eqDeps.PERF.flowRaf) return;
      __eqDeps.PERF.flowRaf = requestAnimationFrame(() => {
        __eqDeps.PERF.flowRaf = 0;
        (0, __eqDeps.drawFlowCanvas)();
      });
    }

function alignFlowPointsToCandles(points, candles, tfSeconds) {
      const rows = Array.isArray(points) ? points : [];
      const bars = Array.isArray(candles) ? candles : [];
      if (!rows.length || !bars.length) return [];
      const inferredTf = bars.length > 1 ? Number(bars[bars.length - 1].time) - Number(bars[bars.length - 2].time) : 0;
      const period = Number(tfSeconds) > 0 ? Number(tfSeconds) : (inferredTf > 0 ? inferredTf : 900);
      const out = [];
      let cursor = 0;
      for (const point of rows) {
        const time = Number(point && point.time);
        const value = Number(point && point.value);
        if (!Number.isFinite(time) || !Number.isFinite(value) || time < Number(bars[0].time)) continue;
        // Bind each sample to the candle that was open at its event timestamp.
        // Samples after the last candle timestamp stay on the current bar only while it is open.
        while (cursor + 1 < bars.length && Number(bars[cursor + 1].time) <= time) cursor++;
        const barTime = Number(bars[cursor].time);
        if (!Number.isFinite(barTime) || time < barTime || time >= barTime + period) continue;
        out.push({ time: barTime, value, sourceTime: time });
      }
      const deduped = new Map();
      out.forEach((row) => deduped.set(row.time, row));
      return Array.from(deduped.values()).sort((x, y) => x.time - y.time);
    }

function drawFlowCanvas() {
      const wrap = __eqDeps.DOM.flowWrap || document.getElementById('flow-panel-wrap');
      const canvasBox = __eqDeps.DOM.flowCanvasBox || document.getElementById('flow-canvas-box');
      const canvas = __eqDeps.DOM.flowCanvas || document.getElementById('flow-canvas');
      const diagEl = __eqDeps.DOM.flowDiag || document.getElementById('flow-diagnosis');
      if (!wrap || !canvas) return;

      const visible = __eqDeps.STATE.showFlow && !__eqDeps.STATE.zenMode;
      wrap.classList.toggle('hidden', !visible);
      if (!visible) return;

      const oiPoints = __eqDeps.STATE.oiPoints || [];
      const lsrPoints = __eqDeps.STATE.lsrPoints || [];
      if (diagEl) {
        if (oiPoints.length >= 2 && lsrPoints.length >= 2) {
          const oiNow = oiPoints[oiPoints.length - 1].value;
          const oiOld = oiPoints[Math.max(0, oiPoints.length - 4)].value;
          const lsrNow = lsrPoints[lsrPoints.length - 1].value;
          const lsrOld = lsrPoints[Math.max(0, lsrPoints.length - 4)].value;
          const oiChg = ((oiNow - oiOld) / Math.max(1e-9, oiOld)) * 100;
          const lsrChg = lsrNow - lsrOld;
          if (oiChg > 0.04 && lsrChg < -0.01) {
            diagEl.className = 'font-bold sem-great truncate';
            diagEl.textContent = `● ACUMULAÇÃO / SQUEEZE (OI ${(0, __eqDeps.fmtSigned)(oiChg, 2, '%')} · LSR ${lsrNow.toFixed(2)} ↓)`;
          } else if (oiChg < -0.10 && lsrNow >= 1.85) {
            diagEl.className = 'font-bold sem-bad truncate';
            diagEl.textContent = `● VAREJO PRESO EM LONGS (OI ${(0, __eqDeps.fmtSigned)(oiChg, 2, '%')} · LSR ${lsrNow.toFixed(2)})`;
          } else {
            diagEl.className = 'font-semibold text-[#d4d4d8] truncate';
            diagEl.textContent = `OI ${(0, __eqDeps.fmtUsd)(oiNow)} (${(0, __eqDeps.fmtSigned)(oiChg, 2, '%')}) · LSR ${lsrNow.toFixed(2)}`;
          }
        } else {
          diagEl.className = 'font-semibold text-[#8a8a95] truncate';
          diagEl.textContent = `${__eqDeps.STATE.symbol}: aguardando amostras OI/LSR`;
        }
      }

      if (__eqDeps.STATE.flowCollapsed) {
        canvasBox?.classList.add('hidden');
        wrap.style.height = '26px';
        return;
      }
      canvasBox?.classList.remove('hidden');
      wrap.style.height = '';

      const box = canvas.parentElement;
      const w = Math.max(200, box.clientWidth || 320);
      const h = Math.max(36, box.clientHeight || 56);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = __eqDeps.PERF.flowCtx || (__eqDeps.PERF.flowCtx = canvas.getContext('2d'));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const candles = __eqDeps.STATE.candles || [];
      const chart = __eqDeps.STATE.chart;
      if (!chart || !candles.length) return;
      const timeScale = chart.timeScale();
      const coords = candles.map((bar) => ({
        time: bar.time,
        x: timeScale.timeToCoordinate(bar.time),
        volume: Number(bar.volume) || 0,
        up: bar.close >= bar.open
      })).filter((row) => row.x !== null && Number.isFinite(row.x))
        .filter((row) => row.x >= -20 && row.x <= w + 20);
      if (!coords.length) return;

      let maxVol = 1;
      coords.forEach((row) => { if (row.volume > maxVol) maxVol = row.volume; });
      ctx.fillStyle = 'rgba(161, 161, 170, 0.22)';
      for (let i = 0; i < coords.length; i++) {
        const row = coords[i];
        const nextX = i + 1 < coords.length ? coords[i + 1].x : row.x + (i > 0 ? row.x - coords[i - 1].x : 5);
        const prevX = i > 0 ? coords[i - 1].x : row.x - (nextX - row.x);
        const barW = Math.max(1, Math.min(12, Math.abs(nextX - prevX) * 0.48));
        const bh = (row.volume / maxVol) * (h * 0.42);
        ctx.fillStyle = row.up ? 'rgba(34, 197, 94, 0.24)' : 'rgba(255, 30, 66, 0.20)';
        ctx.fillRect(row.x - barW / 2, h - bh, barW, bh);
      }

      const drawTimedSeries = (source, color) => {
        const aligned = alignFlowPointsToCandles(source, candles);
        const visibleRows = aligned.map((row) => ({
          x: timeScale.timeToCoordinate(row.time),
          value: row.value,
          time: row.time
        })).filter((row) => row.x !== null && Number.isFinite(row.x) && row.x >= -24 && row.x <= w + 24);
        if (!visibleRows.length) return;

        let minV = Infinity, maxV = -Infinity;
        visibleRows.forEach((row) => { minV = Math.min(minV, row.value); maxV = Math.max(maxV, row.value); });
        const span = Math.max(1e-9, maxV - minV);
        const yOf = (value) => 5 + (1 - (value - minV) / span) * (h - 10);
        if (visibleRows.length === 1) {
          const only = visibleRows[0];
          ctx.beginPath();
          ctx.arc(only.x, yOf(only.value), 2.5, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          return;
        }
        ctx.beginPath();
        for (let i = 0; i < visibleRows.length; i++) {
          const row = visibleRows[i];
          if (i === 0) ctx.moveTo(row.x, yOf(row.value));
          else {
            const prev = visibleRows[i - 1];
            ctx.lineTo(row.x, yOf(prev.value));
            ctx.lineTo(row.x, yOf(row.value));
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.7;
        ctx.lineJoin = 'round';
        ctx.stroke();
      };

      // OI/LSR use their real exchange timestamps and snap to the first candle at/after
      // the observation timestamp; zoom, scroll and timeframe share the candle time scale.
      drawTimedSeries(oiPoints, '#00ff88');
      drawTimedSeries(lsrPoints, '#ff1e42');
    }
    return { renderAiPriceLines, updateSubPanesReadoutAtTime, scheduleFlowDraw, drawFlowCanvas, alignFlowPointsToCandles };
  };
})(window);

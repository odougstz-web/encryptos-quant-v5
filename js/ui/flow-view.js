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

function drawFlowCanvas() {
      const wrap = __eqDeps.DOM.flowWrap || document.getElementById('flow-panel-wrap');
      const canvasBox = __eqDeps.DOM.flowCanvasBox || document.getElementById('flow-canvas-box');
      const canvas = __eqDeps.DOM.flowCanvas || document.getElementById('flow-canvas');
      const diagEl = __eqDeps.DOM.flowDiag || document.getElementById('flow-diagnosis');
      if (!wrap || !canvas) return;

      const visible = __eqDeps.STATE.showFlow && !__eqDeps.STATE.zenMode;
      wrap.classList.toggle('hidden', !visible);
      if (!visible) return;

      if (diagEl) {
        if (__eqDeps.STATE.oiPoints.length >= 4 && __eqDeps.STATE.lsrPoints.length >= 4) {
          const oiNow = __eqDeps.STATE.oiPoints[__eqDeps.STATE.oiPoints.length - 1].value;
          const oiOld = __eqDeps.STATE.oiPoints[__eqDeps.STATE.oiPoints.length - 4].value;
          const lsrNow = __eqDeps.STATE.lsrPoints[__eqDeps.STATE.lsrPoints.length - 1].value;
          const lsrOld = __eqDeps.STATE.lsrPoints[__eqDeps.STATE.lsrPoints.length - 4].value;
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
          diagEl.textContent = `${__eqDeps.STATE.symbol}: Fluxo de Volume Ativo`;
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

      const c = __eqDeps.STATE.candles.slice(-80);
      if (c.length < 5) return;

      let maxVol = 1;
      for (let i = 0; i < c.length; i++) if ((c[i].volume || 0) > maxVol) maxVol = c[i].volume;
      const stepX = w / c.length;
      const barW = Math.max(1.5, stepX - 2);

      ctx.fillStyle = 'rgba(161, 161, 170, 0.24)';
      ctx.beginPath();
      for (let i = 0; i < c.length; i++) {
        if (c[i].close >= c[i].open) {
          const bh = ((c[i].volume || 0) / maxVol) * (h * 0.46);
          ctx.rect(i * stepX + 1, h - bh, barW, bh);
        }
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(113, 113, 122, 0.16)';
      ctx.beginPath();
      for (let i = 0; i < c.length; i++) {
        if (c[i].close < c[i].open) {
          const bh = ((c[i].volume || 0) / maxVol) * (h * 0.46);
          ctx.rect(i * stepX + 1, h - bh, barW, bh);
        }
      }
      ctx.fill();

      const drawNormLine = (pts, color) => {
        if (!pts || pts.length < 3) return;
        const slice = pts.slice(-80);
        let minV = Infinity, maxV = -Infinity;
        for (let i = 0; i < slice.length; i++) {
          if (slice[i].value < minV) minV = slice[i].value;
          if (slice[i].value > maxV) maxV = slice[i].value;
        }
        const span = Math.max(1e-9, maxV - minV);
        ctx.beginPath();
        for (let i = 0; i < slice.length; i++) {
          const px = (i / (slice.length - 1)) * (w - 8) + 4;
          const py = 5 + (1 - (slice[i].value - minV) / span) * (h - 10);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      };

      drawNormLine(__eqDeps.STATE.oiPoints, '#00ff88');
      drawNormLine(__eqDeps.STATE.lsrPoints, '#ff1e42');
    }

    return { renderAiPriceLines, updateSubPanesReadoutAtTime, scheduleFlowDraw, drawFlowCanvas };
  };
})(window);

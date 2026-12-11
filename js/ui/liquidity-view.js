(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.liquidityView = function (__eqDeps) {

function drawHeatmapOverlay() {
      const canvas = __eqDeps.DOM.heatmapCanvas || document.getElementById('heatmap-overlay-canvas');
      if (!canvas) return;

      const w = __eqDeps.PERF.chartW || __eqDeps.DOM.mount?.clientWidth || 320;
      const h = __eqDeps.PERF.chartH || __eqDeps.DOM.mount?.clientHeight || 300;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = __eqDeps.PERF.heatmapCtx || (__eqDeps.PERF.heatmapCtx = canvas.getContext('2d'));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!__eqDeps.STATE.showLiquidity || !__eqDeps.STATE.candleSeries || !__eqDeps.STATE.sortedWalls.length) return;

      const axisReserve = 64;
      const plotW = Math.max(80, w - axisReserve);
      const profileMaxW = Math.min(104, plotW * 0.22);
      const usedLabelYs = [];
      const sorted = __eqDeps.STATE.sortedWalls;
      ctx.font = '600 9.5px "JetBrains Mono", monospace';

      for (let i = 0; i < sorted.length; i++) {
        const wall = sorted[i];
        const y = __eqDeps.STATE.candleSeries.priceToCoordinate(wall.price);
        if (y === null || y < 6 || y > h - 24) continue;

        const ratio = wall.ratio;
        const isAsk = wall.side === 'ASK';
        const isMega = ratio >= 0.72;
        const bandH = Math.max(3.5, Math.min(15, 3.5 + ratio * 11.5));

        if (isMega || ratio >= 0.38) {
          const grad = ctx.createLinearGradient(0, 0, plotW, 0);
          if (isMega) {
            grad.addColorStop(0, 'rgba(249, 115, 22, 0.03)');
            grad.addColorStop(0.6, 'rgba(249, 115, 22, 0.13)');
            grad.addColorStop(1, 'rgba(249, 115, 22, 0.32)');
          } else if (isAsk) {
            grad.addColorStop(0, 'rgba(255, 30, 66, 0.02)');
            grad.addColorStop(1, `rgba(255, 30, 66, ${(0.14 + ratio * 0.18).toFixed(2)})`);
          } else {
            grad.addColorStop(0, 'rgba(34, 197, 94, 0.02)');
            grad.addColorStop(1, `rgba(34, 197, 94, ${(0.14 + ratio * 0.18).toFixed(2)})`);
          }
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = isAsk ? 'rgba(255, 30, 66, 0.07)' : 'rgba(34, 197, 94, 0.07)';
        }
        ctx.fillRect(0, y - bandH / 2, plotW, bandH);

        const barW = Math.max(8, ratio * profileMaxW);
        const barH = Math.max(3, bandH * 0.52);
        ctx.fillStyle = isMega ? 'rgba(249, 115, 22, 0.88)' : (isAsk ? 'rgba(255, 30, 66, 0.65)' : 'rgba(34, 197, 94, 0.65)');
        ctx.fillRect(plotW - barW, y - barH / 2, barW, barH);

        if ((isMega || ratio >= 0.44) && !usedLabelYs.some((uy) => Math.abs(uy - y) < 17)) {
          usedLabelYs.push(y);
          const tw = ctx.measureText(wall.lbl).width + 10;
          const tx = Math.max(8, plotW - barW - tw - 5);

          ctx.fillStyle = 'rgba(12, 12, 14, 0.92)';
          ctx.strokeStyle = isMega ? 'rgba(249, 115, 22, 0.72)' : (isAsk ? 'rgba(255, 30, 66, 0.52)' : 'rgba(34, 197, 94, 0.52)');
          ctx.lineWidth = 1;
          ctx.fillRect(tx, y - 7.5, tw, 15);
          ctx.strokeRect(tx, y - 7.5, tw, 15);
          ctx.fillStyle = isMega ? '#f97316' : '#f4f4f5';
          ctx.fillText(wall.lbl, tx + 5, y + 3);
        }
      }
    }

function renderWallsSidebar(filteredWalls) {
      const box = document.getElementById('side-panel-walls');
      if (!box) return;
      const list = filteredWalls || __eqDeps.STATE.walls.filter((w) => w.usd >= __eqDeps.STATE.minWallUsd);
      const asks = list.filter((w) => w.side === 'ASK').sort((a, b) => b.usd - a.usd);
      const bids = list.filter((w) => w.side === 'BID').sort((a, b) => b.usd - a.usd);
      const totAsk = asks.reduce((s, w) => s + w.usd, 0);
      const totBid = bids.reduce((s, w) => s + w.usd, 0);
      const askPct = Math.round((totAsk / Math.max(1, totAsk + totBid)) * 100);
      const bidPct = 100 - askPct;

      const magnetCls = totAsk > totBid * 1.2 ? 'sem-warn' : totBid > totAsk * 1.2 ? 'sem-great' : 'sem-neutral';
      const magnetTxt = totAsk > totBid * 1.2
        ? '🧲 Ímã Dominante ACIMA (Liquidez ASK)'
        : totBid > totAsk * 1.2
          ? '🟢 Defesa Dominante ABAIXO (Liquidez BID)'
          : '⚖️ Livro Equilibrado (±45%)';

      box.innerHTML = `
        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-2">
          <div class="flex justify-between text-[10px]">
            <span class="sem-bad font-bold">ASK: ${(0, __eqDeps.fmtUsd)(totAsk)} (${askPct}%)</span>
            <span class="sem-good font-bold">BID: ${(0, __eqDeps.fmtUsd)(totBid)} (${bidPct}%)</span>
          </div>
          <div class="w-full h-1.5 bg-terminal-850 rounded-full overflow-hidden flex">
            <div style="width:${askPct}%" class="bg-[#ff1e42]"></div>
            <div style="width:${bidPct}%" class="bg-[#22c55e]"></div>
          </div>
          <div class="text-[10px] ${magnetCls} font-bold">${magnetTxt}</div>
        </div>
        <div class="space-y-1.5">
          <div class="text-[10px] font-bold text-[#a1a1aa]">MAIORES PAREDES ACIMA (ASK)</div>
          ${asks.length ? asks.slice(0, 10).map((w) => `
            <div class="flex items-center justify-between bg-terminal-950 border border-terminal-800 rounded-xl px-2.5 py-1.5 text-[10.5px]">
              <span class="text-white">$${(0, __eqDeps.fmtPrice)(w.price)} <small class="text-[#8a8a95]">(+${w.distPct.toFixed(1)}%)</small></span>
              <strong class="sem-warn">${(0, __eqDeps.fmtUsd)(w.usd)} <small class="text-[#8a8a95]">${w.mkt}</small></strong>
            </div>
          `).join('') : '<div class="text-[#8a8a95] text-[10px]">Nenhuma parede ASK neste filtro.</div>'}
        </div>
        <div class="space-y-1.5 pt-1">
          <div class="text-[10px] font-bold text-[#a1a1aa]">MAIORES DEFESAS ABAIXO (BID)</div>
          ${bids.length ? bids.slice(0, 10).map((w) => `
            <div class="flex items-center justify-between bg-terminal-950 border border-terminal-800 rounded-xl px-2.5 py-1.5 text-[10.5px]">
              <span class="text-white">$${(0, __eqDeps.fmtPrice)(w.price)} <small class="text-[#8a8a95]">(${w.distPct.toFixed(1)}%)</small></span>
              <strong class="sem-good">${(0, __eqDeps.fmtUsd)(w.usd)} <small class="text-[#8a8a95]">${w.mkt}</small></strong>
            </div>
          `).join('') : '<div class="text-[#8a8a95] text-[10px]">Nenhuma parede BID neste filtro.</div>'}
        </div>
      `;
    }

function renderLiquidityOverlay() {
      if (!__eqDeps.STATE.candleSeries) return;
      __eqDeps.STATE.liqLines.forEach((l) => { try { __eqDeps.STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      __eqDeps.STATE.liqLines = [];

      const filtered = (0, __eqDeps.rebuildSortedWallsCache)();
      if (__eqDeps.STATE.showLiquidity && filtered.length) {
        const topAsk = filtered.filter((w) => w.side === 'ASK').sort((a, b) => b.usd - a.usd)[0];
        const topBid = filtered.filter((w) => w.side === 'BID').sort((a, b) => b.usd - a.usd)[0];
        [topAsk, topBid].filter(Boolean).forEach((w) => {
          const line = __eqDeps.STATE.candleSeries.createPriceLine({
            price: w.price,
            color: w.side === 'ASK' ? 'rgba(255, 30, 66, 0.7)' : 'rgba(34, 197, 94, 0.7)',
            lineWidth: 1,
            lineStyle: window.LightweightCharts.LineStyle.Dotted,
            axisLabelVisible: true,
            title: `${w.side === 'ASK' ? 'MAX ASK' : 'MAX BID'} ${(0, __eqDeps.fmtUsd)(w.usd)}`
          });
          __eqDeps.STATE.liqLines.push(line);
        });
      }
      (0, __eqDeps.scheduleHeatmapDraw)();
      (0, __eqDeps.renderWallsSidebar)(filtered);
    }

    return { drawHeatmapOverlay, renderWallsSidebar, renderLiquidityOverlay };
  };
})(window);

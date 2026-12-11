(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyResults1 = function (__eqDeps) {

function renderBatchKpis() {
      const list = __eqDeps.STATE.results;
      if (!list.length) return;

      let netSum = 0, oosSum = 0, totW = 0, totL = 0, totBe = 0, pfSum = 0, ddSum = 0;
      let profitable = 0, oosPos = 0, liveRel = 0, inBoxCnt = 0, sweepReadyCnt = 0;
      let scanIgnCnt = 0, scanHfCnt = 0, scanOiLsrCnt = 0;
      let maxWave = 0, maxWaveSym = '--';

      for (const r of list) {
        const st = r.best.stats;
        const sc = r.scanner;
        netSum += st.netReturnPct;
        oosSum += st.oosNetPct;
        totW += st.wins;
        totL += st.losses;
        totBe += st.scratches || 0;
        pfSum += Math.min(6, st.profitFactor || 0);
        ddSum += st.maxDrawdownPct || 0;
        if (st.netReturnPct > 0) profitable++;
        if (st.oosNetPct > 0) oosPos++;
        if (r.liveStatus?.directTrigger) liveRel++;
        if (r.boxSweepReclaimUp || r.heldHigherLowVsBtc || sc.isSniperCandidate) sweepReadyCnt++;
        if (r.liveStatus?.decisionZone?.inBox || sc.maxRange >= 4) inBoxCnt++;
        if ((sc.ignitionLong || 0) >= 68) scanIgnCnt++;
        if ((sc.tpsRatio || 0) >= 1.30 || (sc.maxTrdLvl || 0) >= 1) scanHfCnt++;
        if ((sc.effOiTrend || 0) > 0 && (sc.effLsrTrend || 0) < 0) scanOiLsrCnt++;
        if (st.maxWavePct > maxWave) { maxWave = st.maxWavePct; maxWaveSym = r.symbol; }
      }

      const avgWr = (totW + totL) > 0 ? Math.round((totW / (totW + totL)) * 100) : 0;
      const avgPf = (pfSum / list.length).toFixed(2);
      const avgDd = (ddSum / list.length).toFixed(1);

      const elNet = document.getElementById('kpi-net-sum');
      elNet.textContent = `${netSum >= 0 ? '+' : ''}${netSum.toFixed(1)}%`;
      elNet.className = `text-base sm:text-lg font-extrabold mt-0.5 ${netSum >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}`;
      document.getElementById('kpi-coins-tested').textContent = `${profitable}/${list.length} moedas lucrativas`;

      const elOos = document.getElementById('kpi-oos-sum');
      elOos.textContent = `${oosSum >= 0 ? '+' : ''}${oosSum.toFixed(1)}%`;
      elOos.className = `text-base sm:text-lg font-extrabold mt-0.5 ${oosSum >= 0 ? 'text-[#38bdf8]' : 'text-[#ff4d6d]'}`;
      document.getElementById('kpi-oos-info').textContent = `${oosPos}/${list.length} positivas no cego`;

      document.getElementById('kpi-winrate').textContent = `${avgWr}%`;
      document.getElementById('kpi-wl-count').textContent = `${totW}W / ${totL}L / ${totBe}BE`;
      document.getElementById('kpi-pf').textContent = avgPf;
      document.getElementById('kpi-avg-dd').textContent = `DD Médio -${avgDd}%`;
      document.getElementById('kpi-max-wave').textContent = `+${maxWave.toFixed(1)}%`;
      document.getElementById('kpi-max-wave-sym').textContent = maxWaveSym;
      document.getElementById('kpi-live-ignitions').textContent = String(liveRel);
      document.getElementById('kpi-decision-sub').textContent = `${inBoxCnt} em Região Decisão`;

      document.getElementById('rf-all').textContent = String(list.length);
      document.getElementById('rf-live').textContent = String(liveRel);
      document.getElementById('rf-sweep').textContent = String(sweepReadyCnt);
      document.getElementById('rf-box').textContent = String(inBoxCnt);
      document.getElementById('rf-ign').textContent = String(scanIgnCnt);
      document.getElementById('rf-hf').textContent = String(scanHfCnt);
      document.getElementById('rf-oilsr').textContent = String(scanOiLsrCnt);
      document.getElementById('rf-oos').textContent = String(oosPos);
    }

function renderEquityCurveCanvas(hoverX = null) {
      const canvas = document.getElementById('equity-canvas');
      const titleEl = document.getElementById('equity-chart-title');
      const resetBtn = document.getElementById('btn-reset-curve');
      const readoutEl = document.getElementById('equity-hover-readout');
      if (!canvas) return;

      const rect = canvas.parentElement.getBoundingClientRect();
      const w = Math.max(280, rect.width || 340);
      const h = Math.max(165, rect.height || 220);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!__eqDeps.STATE.results.length) {
        ctx.fillStyle = '#7c8b9e';
        ctx.font = '12px "JetBrains Mono", monospace';
        ctx.fillText('Toque em "🚀 Rodar Backtest Turbo (3x)" para traçar a curva IS + OOS 30%...', 16, h / 2);
        return;
      }

      let events = [];
      let oosMarkerTime = __eqDeps.STATE.results[0].oosTime;

      if (__eqDeps.STATE.selectedCurveSym) {
        const item = __eqDeps.STATE.results.find((r) => r.symbol === __eqDeps.STATE.selectedCurveSym);
        if (item) {
          oosMarkerTime = item.oosTime;
          titleEl.textContent = `📈 Curva Isolada: ${item.symbol} (${item.best.strategy.name})`;
          resetBtn?.classList.remove('hidden');
          events = item.best.signals.filter((s) => s.outcome !== 'OPEN').map((s) => ({
            time: s.exitTime || s.time,
            deltaPct: s.resultPct,
            label: `${item.symbol} ${s.outcome}`
          }));
        }
      } else {
        titleEl.textContent = `📈 Curva Consolidada da Carteira (${__eqDeps.STATE.results.length} Moedas • Média Equal-Weight Pós-0,15%)`;
        resetBtn?.classList.add('hidden');
        const n = Math.max(1, __eqDeps.STATE.results.length);
        for (const r of __eqDeps.STATE.results) {
          for (const s of r.best.signals) {
            if (s.outcome !== 'OPEN') {
              events.push({
                time: s.exitTime || s.time,
                deltaPct: s.resultPct / n,
                label: `${r.symbol} (${s.resultPct >= 0 ? '+' : ''}${s.resultPct}%)`
              });
            }
          }
        }
      }

      events.sort((a, b) => a.time - b.time);
      const pts = [{ time: __eqDeps.STATE.results[0].firstTime, eq: 0, label: 'Início' }];
      let acc = 0;
      for (const ev of events) {
        acc += ev.deltaPct;
        pts.push({ time: ev.time, eq: Number(acc.toFixed(2)), label: ev.label });
      }
      __eqDeps.STATE.renderedCurvePts = pts;

      const padL = 14, padR = 70, padT = 18, padB = 22;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const eqVals = pts.map((p) => p.eq);
      const minEq = Math.min(0, ...eqVals);
      const maxEq = Math.max(1, ...eqVals);
      const spanEq = Math.max(0.5, maxEq - minEq);

      const xOf = (i) => padL + (pts.length <= 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW);
      const yOf = (v) => padT + (1 - (v - minEq) / spanEq) * plotH;

      // Grade Horizontal + Linha 0%
      ctx.strokeStyle = 'rgba(32, 41, 56, 0.55)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 4; g++) {
        const gy = padT + (g / 4) * plotH;
        const gv = maxEq - (g / 4) * spanEq;
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
        ctx.fillStyle = '#7c8b9e';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`${gv >= 0 ? '+' : ''}${gv.toFixed(1)}%`, w - padR + 6, gy + 3);
      }

      if (minEq < 0 && maxEq > 0) {
        const yZero = yOf(0);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(124, 139, 158, 0.45)';
        ctx.beginPath(); ctx.moveTo(padL, yZero); ctx.lineTo(w - padR, yZero); ctx.stroke();
        ctx.restore();
      }

      // Zona Teste Cego Fora da Amostra (30% OOS)
      const oosIdx = pts.findIndex((p) => p.time >= oosMarkerTime);
      if (oosIdx > 0) {
        const ox = xOf(oosIdx);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
        ctx.fillRect(ox, padT, w - padR - ox, plotH);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#38bdf8';
        ctx.beginPath(); ctx.moveTo(ox, padT); ctx.lineTo(ox, h - padB); ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.fillText('OOS 30% (Teste Cego) →', Math.min(w - padR - 140, ox + 6), padT + 12);
        ctx.restore();
      }

      const finalEq = pts[pts.length - 1].eq;
      const col = finalEq >= 0 ? '#00d992' : '#ff4d6d';
      const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
      grad.addColorStop(0, finalEq >= 0 ? 'rgba(0, 217, 146, 0.28)' : 'rgba(255, 77, 109, 0.25)');
      grad.addColorStop(1, 'rgba(9, 12, 16, 0)');

      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = xOf(i), py = yOf(pts[i].eq);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.lineTo(xOf(pts.length - 1), h - padB);
      ctx.lineTo(xOf(0), h - padB);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Inspeção interativa Touch / Mouse Crosshair
      if (hoverX !== null && pts.length > 1) {
        const ratio = Math.max(0, Math.min(1, (hoverX - padL) / Math.max(1, plotW)));
        const idx = Math.round(ratio * (pts.length - 1));
        const pt = pts[idx];
        if (pt) {
          const cx = xOf(idx), cy = yOf(pt.eq);
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, h - padB); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();

          if (readoutEl) {
            const dtStr = new Date(pt.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            const sampleLbl = idx >= oosIdx && oosIdx > 0 ? '🧪 OOS 30%' : '🏋️ Treino IS';
            readoutEl.textContent = `[${sampleLbl}] ${dtStr} • Trade #${idx}/${pts.length - 1} (${pt.label}) • Acumulado: ${pt.eq >= 0 ? '+' : ''}${pt.eq.toFixed(2)}%`;
          }
        }
      }
    }

function getFilteredAndSortedResults() {
      const q = __eqDeps.STATE.searchQuery.trim().toUpperCase();
      const arr = __eqDeps.STATE.results.filter((r) => {
        if (q && !r.symbol.includes(q)) return false;
        const sc = r.scanner;
        if (__eqDeps.STATE.resultFilter === 'LIVE_RELEASE') return Boolean(r.liveStatus?.directTrigger);
        if (__eqDeps.STATE.resultFilter === 'SWEEP_READY') return Boolean(r.boxSweepReclaimUp || r.heldHigherLowVsBtc || sc.isSniperCandidate);
        if (__eqDeps.STATE.resultFilter === 'DECISION_BOX') return Boolean(r.liveStatus?.decisionZone?.inBox || sc.maxRange >= 4);
        if (__eqDeps.STATE.resultFilter === 'SCAN_IGNITION') return (sc.ignitionLong || 0) >= 68;
        if (__eqDeps.STATE.resultFilter === 'SCAN_HF') return (sc.tpsRatio || 0) >= 1.30 || (sc.maxTrdLvl || 0) >= 1;
        if (__eqDeps.STATE.resultFilter === 'SCAN_OILSR') return (sc.effOiTrend || 0) > 0 && (sc.effLsrTrend || 0) < 0;
        if (__eqDeps.STATE.resultFilter === 'OOS_POS') return r.best.stats.oosNetPct > 0;
        return true;
      });

      const sorters = {
        rankScore: (a, b) => b.best.stats.rankScore - a.best.stats.rankScore,
        netReturnPct: (a, b) => b.best.stats.netReturnPct - a.best.stats.netReturnPct,
        oosNetPct: (a, b) => b.best.stats.oosNetPct - a.best.stats.oosNetPct,
        winRate: (a, b) => b.best.stats.winRate - a.best.stats.winRate,
        profitFactor: (a, b) => b.best.stats.profitFactor - a.best.stats.profitFactor,
        maxWavePct: (a, b) => b.best.stats.maxWavePct - a.best.stats.maxWavePct,
        scannerScore: (a, b) => (b.scanner.ignitionLong || 0) - (a.scanner.ignitionLong || 0),
        tps1m: (a, b) => (b.scanner.tps1m || 0) - (a.scanner.tps1m || 0),
        tpsRatio: (a, b) => (b.scanner.tpsRatio || 0) - (a.scanner.tpsRatio || 0),
        oiTrend: (a, b) => (b.scanner.effOiTrend || 0) - (a.scanner.effOiTrend || 0),
        expBtc: (a, b) => (b.scanner.expBtc5m || 0) - (a.scanner.expBtc5m || 0)
      };
      arr.sort(sorters[__eqDeps.STATE.sortBy] || sorters.rankScore);
      return arr;
    }

function formatRangeBadge(lvl) {
      if (lvl >= 5) return '<span class="px-1.5 py-0.5 rounded bg-[#ff4d6d]/20 text-[#ff4d6d] font-bold text-[9.5px]">R5 VERM</span>';
      if (lvl === 4) return '<span class="px-1.5 py-0.5 rounded bg-[#fb923c]/20 text-[#fb923c] font-bold text-[9.5px]">R4 LAR</span>';
      if (lvl === 3) return '<span class="px-1.5 py-0.5 rounded bg-[#f5b700]/15 text-[#f5b700] text-[9.5px]">R3</span>';
      return `<span class="text-[9.5px] text-[#7c8b9e]">R${lvl || 0}</span>`;
    }

    return { renderBatchKpis, renderEquityCurveCanvas, getFilteredAndSortedResults, formatRangeBadge };
  };
})(window);

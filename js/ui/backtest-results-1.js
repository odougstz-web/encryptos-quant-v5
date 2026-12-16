(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestResults1 = function (__eqDeps) {

function renderBatchKpis() {
      const list = __eqDeps.STATE.results;
      if (!list.length) {
        const reset = (id, value, className) => {
          const el = document.getElementById(id);
          if (!el) return;
          el.textContent = value;
          if (className) el.className = className;
        };
        reset('kpi-net-sum', '—', 'text-base sm:text-lg font-extrabold sem-neutral mt-0.5');
        reset('kpi-coins-tested', '0 moedas analisadas', 'text-[9.5px] text-[#71717a]');
        reset('kpi-oos-sum', '—', 'text-base sm:text-lg font-extrabold sem-neutral mt-0.5');
        reset('kpi-oos-info', '0 positivas OOS', 'text-[9.5px] text-[#71717a]');
        reset('kpi-winrate', '—', 'text-base sm:text-lg font-extrabold sem-neutral mt-0.5');
        reset('kpi-wl-count', '0W / 0L / 0BE', 'text-[9.5px] text-[#71717a]');
        reset('kpi-pf', '—', 'text-base sm:text-lg font-extrabold sem-neutral mt-0.5');
        reset('kpi-avg-dd', 'DD Médio —', 'text-[9.5px] text-[#71717a]');
        reset('kpi-max-wave', '—', 'text-base sm:text-lg font-extrabold sem-neutral mt-0.5');
        reset('kpi-max-wave-sym', '—', 'text-[9.5px] text-[#71717a]');
        reset('kpi-live-ignitions', '0', 'text-xl font-extrabold sem-neutral mt-0.5');
        reset('kpi-decision-sub', '0 em Decisão', 'text-[9.5px] text-[#71717a]');
        ['rf-all', 'rf-live', 'rf-sweep', 'rf-box', 'rf-ign', 'rf-hf', 'rf-oilsr', 'rf-oos'].forEach((id) => reset(id, '0', ''));
        return;
      }

      let netSum = 0, oosSum = 0, totW = 0, totL = 0, totBe = 0, pfSum = 0, ddSum = 0;
      let profitable = 0, oosPos = 0, liveRel = 0, inBoxCnt = 0, sweepReadyCnt = 0;
      let scanIgnCnt = 0, scanHfCnt = 0, scanOiLsrCnt = 0;
      let maxWave = 0, maxWaveSym = '--';

      for (const r of list) {
        const st = r.best.stats, sc = r.scanner;
        netSum += st.netReturnPct;
        oosSum += st.oosNetPct;
        totW += st.wins; totL += st.losses; totBe += st.scratches || 0;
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
      const avgPf = Number((pfSum / list.length).toFixed(2));
      const avgDd = (ddSum / list.length).toFixed(1);

      const elNet = document.getElementById('kpi-net-sum');
      elNet.textContent = `${netSum >= 0 ? '+' : ''}${netSum.toFixed(1)}%`;
      elNet.className = `text-base sm:text-lg font-extrabold mt-0.5 ${(0, __eqDeps.signedToneText)(netSum, 50, 1, -1, -25)}`;
      document.getElementById('kpi-coins-tested').textContent = `${profitable}/${list.length} lucrativas`;

      const elOos = document.getElementById('kpi-oos-sum');
      elOos.textContent = `${oosSum >= 0 ? '+' : ''}${oosSum.toFixed(1)}%`;
      elOos.className = `text-base sm:text-lg font-extrabold mt-0.5 ${(0, __eqDeps.signedToneText)(oosSum, 20, 0.5, -0.5, -15)}`;
      document.getElementById('kpi-oos-info').textContent = `${oosPos}/${list.length} positivas OOS`;

      const wrEl = document.getElementById('kpi-winrate');
      wrEl.textContent = `${avgWr}%`;
      wrEl.className = `text-base sm:text-lg font-extrabold mt-0.5 ${(0, __eqDeps.winRateToneText)(avgWr)}`;
      document.getElementById('kpi-wl-count').textContent = `${totW}W / ${totL}L / ${totBe}BE`;

      const pfEl = document.getElementById('kpi-pf');
      pfEl.textContent = String(avgPf);
      pfEl.className = `text-base sm:text-lg font-extrabold mt-0.5 ${avgPf >= 2.2 ? 'sem-great' : avgPf >= 1.4 ? 'sem-good' : avgPf >= 1.0 ? 'sem-neutral' : 'sem-bad'}`;
      document.getElementById('kpi-avg-dd').textContent = `DD Médio -${avgDd}%`;

      document.getElementById('kpi-max-wave').textContent = `+${maxWave.toFixed(1)}%`;
      document.getElementById('kpi-max-wave-sym').textContent = maxWaveSym;
      document.getElementById('kpi-live-ignitions').textContent = String(liveRel);
      document.getElementById('kpi-decision-sub').textContent = `${inBoxCnt} em Decisão`;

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
      const h = Math.max(160, rect.height || 210);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!__eqDeps.STATE.results.length) {
        ctx.fillStyle = '#8a8a95';
        ctx.font = '11.5px "JetBrains Mono", monospace';
        ctx.fillText('Configure Alavancagem/Stop/BE acima e toque em "🚀 Rodar Backtest Turbo (3x)"...', 14, h / 2);
        return;
      }

      let events = [];
      let oosMarkerTime = __eqDeps.STATE.results[0].oosTime;

      if (__eqDeps.STATE.selectedCurveSym) {
        const item = __eqDeps.STATE.results.find((r) => r.symbol === __eqDeps.STATE.selectedCurveSym);
        if (item) {
          oosMarkerTime = item.oosTime;
          titleEl.textContent = `📈 Curva ${item.symbol} (${__eqDeps.STATE.leverage}x · ${item.best.strategy.name})`;
          resetBtn?.classList.remove('hidden');
          events = item.best.signals.filter((s) => s.outcome !== 'OPEN').map((s) => ({
            time: s.exitTime || s.time, deltaPct: s.resultPct, label: `${item.symbol} ${s.outcome}`
          }));
        }
      } else {
        titleEl.textContent = `📈 Curva Carteira (${__eqDeps.STATE.results.length} Moedas • ${__eqDeps.STATE.leverage}x • Média Equal-Weight)`;
        resetBtn?.classList.add('hidden');
        const n = Math.max(1, __eqDeps.STATE.results.length);
        for (const r of __eqDeps.STATE.results) {
          for (const s of r.best.signals) {
            if (s.outcome !== 'OPEN') events.push({ time: s.exitTime || s.time, deltaPct: s.resultPct / n, label: `${r.symbol} (${s.resultPct >= 0 ? '+' : ''}${s.resultPct}%)` });
          }
        }
      }

      events.sort((a, b) => a.time - b.time);
      const pts = [{ time: __eqDeps.STATE.results[0].firstTime, eq: 0, label: 'Início' }];
      let acc = 0;
      for (const ev of events) { acc += ev.deltaPct; pts.push({ time: ev.time, eq: Number(acc.toFixed(2)), label: ev.label }); }
      __eqDeps.STATE.renderedCurvePts = pts;

      const padL = 12, padR = 68, padT = 16, padB = 20;
      const plotW = w - padL - padR, plotH = h - padT - padB;
      const eqVals = pts.map((p) => p.eq);
      const minEq = Math.min(0, ...eqVals), maxEq = Math.max(1, ...eqVals);
      const spanEq = Math.max(0.5, maxEq - minEq);
      const xOf = (i) => padL + (pts.length <= 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW);
      const yOf = (v) => padT + (1 - (v - minEq) / spanEq) * plotH;

      ctx.strokeStyle = 'rgba(35, 35, 41, 0.75)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 4; g++) {
        const gy = padT + (g / 4) * plotH;
        const gv = maxEq - (g / 4) * spanEq;
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
        ctx.fillStyle = '#8a8a95';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`${gv >= 0 ? '+' : ''}${gv.toFixed(1)}%`, w - padR + 5, gy + 3);
      }

      const oosIdx = pts.findIndex((p) => p.time >= oosMarkerTime);
      if (oosIdx > 0) {
        const ox = xOf(oosIdx);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fillRect(ox, padT, w - padR - ox, plotH);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#71717a';
        ctx.beginPath(); ctx.moveTo(ox, padT); ctx.lineTo(ox, h - padB); ctx.stroke();
        ctx.fillStyle = '#d4d4d8';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.fillText('OOS 30% →', Math.min(w - padR - 75, ox + 6), padT + 11);
        ctx.restore();
      }

      const finalEq = pts[pts.length - 1].eq;
      const col = finalEq >= 0 ? '#00ff88' : '#ff1e42';
      const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
      grad.addColorStop(0, finalEq >= 0 ? 'rgba(0, 255, 136, 0.22)' : 'rgba(255, 30, 66, 0.22)');
      grad.addColorStop(1, 'rgba(5, 5, 6, 0)');

      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = xOf(i), py = yOf(pts[i].eq);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineTo(xOf(pts.length - 1), h - padB);
      ctx.lineTo(xOf(0), h - padB);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      if (hoverX !== null && pts.length > 1) {
        const ratio = Math.max(0, Math.min(1, (hoverX - padL) / Math.max(1, plotW)));
        const idx = Math.round(ratio * (pts.length - 1));
        const pt = pts[idx];
        if (pt) {
          const cx = xOf(idx), cy = yOf(pt.eq);
          ctx.strokeStyle = 'rgba(255,255,255,0.3)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, h - padB); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
          if (readoutEl) {
            const dtStr = new Date(pt.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            readoutEl.textContent = `${dtStr} • #${idx}/${pts.length - 1} (${pt.label}) • Acumulado: ${pt.eq >= 0 ? '+' : ''}${pt.eq.toFixed(2)}%`;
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
        oiTrend: (a, b) => (b.scanner.effOiTrend || 0) - (a.scanner.effOiTrend || 0),
        expBtc: (a, b) => (b.scanner.expBtc5m || 0) - (a.scanner.expBtc5m || 0)
      };
      arr.sort(sorters[__eqDeps.STATE.sortBy] || sorters.rankScore);
      return arr;
    }

function formatRangeBadge(lvl) {
      if (lvl >= 5) return '<span class="px-1.5 py-0.5 rounded badge-bad font-bold text-[9.5px]">R5</span>';
      if (lvl === 4) return '<span class="px-1.5 py-0.5 rounded badge-warn font-bold text-[9.5px]">R4</span>';
      if (lvl === 3) return '<span class="px-1.5 py-0.5 rounded badge-neutral text-[9.5px]">R3</span>';
      return `<span class="text-[9.5px] text-[#71717a]">R${lvl || 0}</span>`;
    }

    return { renderBatchKpis, renderEquityCurveCanvas, getFilteredAndSortedResults, formatRangeBadge };
  };
})(window);

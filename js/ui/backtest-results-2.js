(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestResults2 = function (__eqDeps) {

function renderResultsViews() {
      const fullList = (0, __eqDeps.getFilteredAndSortedResults)();
      const totalPages = Math.max(1, Math.ceil(fullList.length / __eqDeps.PAGE_SIZE));
      __eqDeps.STATE.page = Math.min(Math.max(1, __eqDeps.STATE.page), totalPages);
      const startIdx = (__eqDeps.STATE.page - 1) * __eqDeps.PAGE_SIZE;
      const pageItems = fullList.slice(startIdx, startIdx + __eqDeps.PAGE_SIZE);

      document.getElementById('page-info-label').textContent = `Página ${__eqDeps.STATE.page} de ${totalPages} (${fullList.length} ativos)`;
      document.getElementById('btn-prev-page').disabled = __eqDeps.STATE.page <= 1;
      document.getElementById('btn-next-page').disabled = __eqDeps.STATE.page >= totalPages;

      const tbody = document.getElementById('results-desktop-tbody');
      const mCards = document.getElementById('results-mobile-cards');

      if (!pageItems.length) {
        const empty = `<div class="text-xs text-[#8a8a95] bg-terminal-950 border border-terminal-800 rounded-xl p-6 text-center">Nenhum ativo neste filtro. Toque em <strong class="text-white">🚀 Rodar Backtest Turbo (3x)</strong> acima!</div>`;
        if (mCards) mCards.innerHTML = empty;
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="py-6">${empty}</td></tr>`;
        return;
      }

      if (tbody) {
        tbody.innerHTML = pageItems.map((r, idx) => {
          const rankNum = startIdx + idx + 1;
          const st = r.best.stats, lv = r.liveStatus, dz = lv?.decisionZone, sc = r.scanner;
          const p = sc.pillars || { p1: 0, p2: 0, p3: 0, p4: 0 };
          const stageBadge = lv?.directTrigger
            ? `<span class="px-2 py-0.5 rounded-lg badge-great font-bold text-[10px]">💥 GATILHO</span>`
            : dz?.inBox
              ? `<span class="px-2 py-0.5 rounded-lg badge-warn font-bold text-[10px]">📦 DECISÃO</span>`
              : `<span class="px-2 py-0.5 rounded-lg badge-neutral text-[10px]">Monitorando</span>`;

          return `
            <tr class="hover:bg-terminal-850/70 transition">
              <td class="py-2.5 px-2.5">
                <button type="button" data-curve-sym="${r.symbol}" class="text-left">
                  <span class="text-[#71717a] mr-1">#${rankNum}</span>
                  <strong class="text-white hover:underline">${r.symbol}</strong>
                  <div class="text-[10px] text-[#8a8a95]">$${(0, __eqDeps.fmtPrice)(r.lastPrice)}</div>
                </button>
              </td>
              <td class="py-2.5 px-2.5">
                <div class="flex items-center gap-1.5">${stageBadge} ${(0, __eqDeps.formatRangeBadge)(Math.max(sc.maxRange || 0, dz?.maxRangeLvl || 0))}</div>
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="px-1.5 py-0.5 rounded ${(0, __eqDeps.scoreToneBadge)(sc.ignitionLong)}">${sc.ignitionLong}</strong>
                <div class="text-[9.5px] text-[#8a8a95] mt-0.5">${p.p1}/${p.p2}/${p.p3}/${p.p4}</div>
              </td>
              <td class="py-2.5 px-2.5 text-[10px]">
                <div>TPS: <strong class="text-white">${sc.tps1m}/s</strong> <span class="text-[#8a8a95]">(${sc.tpsRatio}x)</span></div>
                <div>OI: <span class="${(0, __eqDeps.signedToneText)(sc.effOiTrend, 2.5, 0.25, -0.25, -2)}">${(0, __eqDeps.fmtSigned)(sc.effOiTrend, 1)}</span> · BTC: <strong class="${(0, __eqDeps.signedToneText)(sc.expBtc5m, 4, 0.3, -0.3, -3)}">${(0, __eqDeps.fmtSigned)(sc.expBtc5m, 1)}</strong></div>
              </td>
              <td class="py-2.5 px-2.5 max-w-[185px]">
                <div class="text-white font-semibold truncate">${r.best.strategy.name}</div>
                <div class="text-[10px] text-[#8a8a95]">Max +${st.maxWavePct}%</div>
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="${(0, __eqDeps.winRateToneText)(st.winRate)}">${st.winRate}%</strong>
                <div class="text-[10px] text-[#8a8a95]">${st.wins}W/${st.losses}L/${st.scratches || 0}BE</div>
              </td>
              <td class="py-2.5 px-2.5 font-extrabold ${(0, __eqDeps.signedToneText)(st.netReturnPct, 25, 1, -1, -15)}">
                ${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="${(0, __eqDeps.signedToneText)(st.oosNetPct, 10, 0.5, -0.5, -10)}">${st.oosNetPct >= 0 ? '+' : ''}${st.oosNetPct}%</strong>
                <div class="text-[10px] text-[#8a8a95]">PF ${st.profitFactor} · DD -${st.maxDrawdownPct}%</div>
              </td>
              <td class="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1">
                <button type="button" data-dna-sym="${r.symbol}" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold text-[10px]">🧬 DNA</button>
                <button type="button" data-audit-sym="${r.symbol}" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 text-[#d4d4d8] text-[10px]">🔍 ${st.totalExec}</button>
                <button type="button" data-pin-sym="${r.symbol}" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 text-[#d4d4d8] text-[10px]">🌐</button>
                <button type="button" data-paper-sym="${r.symbol}" class="px-2 py-1 rounded-lg badge-good font-bold text-[10px]">🚀 Ord</button>
                <a href="./chart.html?symbol=${r.symbol}" class="inline-block px-2 py-1 rounded-lg bg-white text-[#050506] font-extrabold text-[10px]">Chart</a>
              </td>
            </tr>
          `;
        }).join('');
      }

      if (mCards) {
        mCards.innerHTML = pageItems.map((r, idx) => {
          const rankNum = startIdx + idx + 1;
          const st = r.best.stats, lv = r.liveStatus, dz = lv?.decisionZone, sc = r.scanner;
          return `
            <div class="bg-terminal-950 border ${lv?.directTrigger ? 'border-[#00ff88]/55' : 'border-terminal-800'} rounded-2xl p-3 space-y-2 tabular-nums">
              <div class="flex items-center justify-between gap-2">
                <button type="button" data-curve-sym="${r.symbol}" class="text-left">
                  <span class="text-xs text-[#71717a]">#${rankNum}</span>
                  <strong class="text-sm text-white ml-1">${r.symbol}</strong>
                  <span class="text-xs text-[#8a8a95] ml-1">$${(0, __eqDeps.fmtPrice)(r.lastPrice)}</span>
                </button>
                <div class="flex items-center gap-1">
                  ${(0, __eqDeps.formatRangeBadge)(Math.max(sc.maxRange || 0, dz?.maxRangeLvl || 0))}
                  <span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${(0, __eqDeps.scoreToneBadge)(sc.ignitionLong)}">${sc.ignitionLong}</span>
                </div>
              </div>
              <div class="text-[10px] text-[#d4d4d8] font-semibold truncate">${r.best.strategy.name}</div>
              <div class="grid grid-cols-4 gap-1.5 bg-terminal-900 rounded-xl p-2 text-center border border-terminal-800 text-[10.5px]">
                <div><span class="text-[9px] text-[#8a8a95] block">ROE ${__eqDeps.STATE.leverage}x</span><strong class="${(0, __eqDeps.signedToneText)(st.netReturnPct, 25, 1, -1, -15)}">${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%</strong></div>
                <div><span class="text-[9px] text-[#8a8a95] block">OOS 30%</span><strong class="${(0, __eqDeps.signedToneText)(st.oosNetPct, 10, 0.5, -0.5, -10)}">${st.oosNetPct >= 0 ? '+' : ''}${st.oosNetPct}%</strong></div>
                <div><span class="text-[9px] text-[#8a8a95] block">Win</span><strong class="${(0, __eqDeps.winRateToneText)(st.winRate)}">${st.winRate}%</strong></div>
                <div><span class="text-[9px] text-[#8a8a95] block">PF</span><strong class="text-white">${st.profitFactor}</strong></div>
              </div>
              <div class="grid grid-cols-5 gap-1 pt-0.5 text-[10px]">
                <button type="button" data-dna-sym="${r.symbol}" class="py-1.5 rounded-xl bg-terminal-850 border border-terminal-700 text-white font-bold">🧬</button>
                <button type="button" data-audit-sym="${r.symbol}" class="py-1.5 rounded-xl bg-terminal-850 text-[#d4d4d8] font-semibold">🔍 ${st.totalExec}</button>
                <button type="button" data-pin-sym="${r.symbol}" class="py-1.5 rounded-xl bg-terminal-850 text-[#d4d4d8] font-bold">🌐</button>
                <button type="button" data-paper-sym="${r.symbol}" class="py-1.5 rounded-xl badge-good font-bold">🚀</button>
                <a href="./chart.html?symbol=${r.symbol}" class="py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-center">Chart</a>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    return { renderResultsViews };
  };
})(window);

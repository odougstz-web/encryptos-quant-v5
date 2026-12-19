(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyResults2 = function (__eqDeps) {

function renderResultsViews() {
      const fullList = (0, __eqDeps.getFilteredAndSortedResults)();
      const totalPages = Math.max(1, Math.ceil(fullList.length / __eqDeps.PAGE_SIZE));
      __eqDeps.STATE.page = Math.min(Math.max(1, __eqDeps.STATE.page), totalPages);
      const startIdx = (__eqDeps.STATE.page - 1) * __eqDeps.PAGE_SIZE;
      const pageItems = fullList.slice(startIdx, startIdx + __eqDeps.PAGE_SIZE);

      document.getElementById('page-info-label').textContent = `Página ${__eqDeps.STATE.page} de ${totalPages} (${fullList.length} ativos filtrados)`;
      document.getElementById('btn-prev-page').disabled = __eqDeps.STATE.page <= 1;
      document.getElementById('btn-next-page').disabled = __eqDeps.STATE.page >= totalPages;

      const tbody = document.getElementById('results-desktop-tbody');
      const mCards = document.getElementById('results-mobile-cards');

      if (!pageItems.length) {
        const empty = `<div class="text-xs text-[#7c8b9e] bg-terminal-950 border border-terminal-800 rounded-xl p-6 text-center">Nenhum ativo neste filtro ainda. Escolha uma gaveta acima e toque em <strong>🚀 Rodar Backtest Turbo (3x)</strong>!</div>`;
        if (mCards) mCards.innerHTML = empty;
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="py-6">${empty}</td></tr>`;
        return;
      }

      if (tbody) {
        tbody.innerHTML = pageItems.map((r, idx) => {
          const rankNum = startIdx + idx + 1;
          const st = r.best.stats;
          const lv = r.liveStatus;
          const dz = lv?.decisionZone;
          const sc = r.scanner;
          const p = sc.pillars || { p1: 0, p2: 0, p3: 0, p4: 0 };

          const stageBadge = r.boxSweepReclaimUp
            ? `<span class="px-2 py-0.5 rounded-lg bg-[#00d992]/20 text-[#00d992] border border-[#00d992]/50 font-bold text-[10px]">🧲 SWEEP➔🚀</span>`
            : lv?.directTrigger
              ? `<span class="px-2 py-0.5 rounded-lg bg-[#00d992]/20 text-[#00d992] border border-[#00d992]/40 font-bold text-[10px]">💥 GATILHO ATIVO</span>`
              : dz?.inBox
                ? `<span class="px-2 py-0.5 rounded-lg bg-[#f5b700]/20 text-[#f5b700] border border-[#f5b700]/40 font-bold text-[10px]">📦 DECISÃO (${dz.coilBars || 0}v)</span>`
                : `<span class="px-2 py-0.5 rounded-lg bg-terminal-850 text-[#7c8b9e] text-[10px]">Monitorando</span>`;

          return `
            <tr class="hover:bg-terminal-850/70 transition">
              <td class="py-2.5 px-2.5">
                <button type="button" data-curve-sym="${r.symbol}" class="text-left group">
                  <span class="text-[#7c8b9e] mr-1">#${rankNum}</span>
                  <strong class="text-white group-hover:text-[#38bdf8] underline decoration-dotted">${r.symbol}</strong>
                  ${r.fromCloudFeed ? '<span title="Hidratada pela Nuvem 15s" class="text-[9px] text-[#38bdf8] ml-0.5">☁️</span>' : ''}
                  <div class="text-[10px] text-[#7c8b9e]">$${(0, __eqDeps.fmtPrice)(r.lastPrice)} ${r.heldHigherLowVsBtc ? '<span class="text-[#38bdf8]">🛡️HL</span>' : ''}</div>
                </button>
              </td>
              <td class="py-2.5 px-2.5">
                <div class="flex items-center gap-1.5">${stageBadge} ${(0, __eqDeps.formatRangeBadge)(Math.max(sc.maxRange || 0, dz?.maxRangeLvl || 0))}</div>
                ${dz?.boxLow && dz?.boxHigh ? `<div class="text-[9.5px] text-[#7c8b9e] mt-0.5">Caixa: $${(0, __eqDeps.fmtPrice)(dz.boxLow)} ➔ $${(0, __eqDeps.fmtPrice)(dz.boxHigh)}</div>` : ''}
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="${sc.ignitionLong >= 68 ? 'text-[#00d992]' : 'text-white'}">${sc.ignitionLong}/100</strong>
                <div class="text-[9.5px] text-[#7c8b9e]">
                  <span class="text-[#00d992]">${p.p1}</span>/<span class="text-[#00d992]">${p.p2}</span>/<span class="text-[#38bdf8]">${p.p3}</span>/<span class="text-[#f5b700]">${p.p4}</span>
                </div>
              </td>
              <td class="py-2.5 px-2.5 text-[10px]">
                <div>TPS: <strong class="text-[#38bdf8]">${sc.tps1m}/s</strong> <span class="text-[#f5b700]">(${sc.tpsRatio}x)</span></div>
                <div>OI: <span class="${sc.effOiTrend >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(0, __eqDeps.fmtSigned)(sc.effOiTrend, 1)}</span> · BTC: <strong class="${sc.expBtc5m >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(0, __eqDeps.fmtSigned)(sc.expBtc5m, 1)}</strong></div>
              </td>
              <td class="py-2.5 px-2.5 max-w-[195px]">
                <div class="text-white font-semibold truncate">${r.best.strategy.name}</div>
                <div class="text-[10px] text-[#7c8b9e]">${r.best.strategy.stopLabel} · Max +${st.maxWavePct}%</div>
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="text-white">${st.winRate}%</strong>
                <div class="text-[10px] text-[#7c8b9e]">${st.wins}W/${st.losses}L/${st.scratches || 0}BE</div>
              </td>
              <td class="py-2.5 px-2.5 font-extrabold ${st.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">
                ${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%
              </td>
              <td class="py-2.5 px-2.5">
                <strong class="${st.oosNetPct >= 0 ? 'text-[#38bdf8]' : 'text-[#ff4d6d]'}">${st.oosNetPct >= 0 ? '+' : ''}${st.oosNetPct}%</strong>
                <div class="text-[10px] text-[#f5b700]">PF ${st.profitFactor} · DD -${st.maxDrawdownPct}%</div>
              </td>
              <td class="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1">
                <button type="button" data-dna-sym="${r.symbol}" title="Refinar DNA cruzando Wins vs Losses para cortar stops" class="px-2 py-1 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 text-[#38bdf8] font-bold text-[10px]">🧬 DNA</button>
                <button type="button" data-audit-sym="${r.symbol}" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 text-[#edf2f7] text-[10px]">🔍 ${st.totalExec}</button>
                <button type="button" data-pin-sym="${r.symbol}" title="Salvar e replicar como Estratégia Mestre no Painel Todo" class="px-2 py-1 rounded-lg bg-[#c084fc]/20 hover:bg-[#c084fc]/30 text-[#e9d5ff] font-bold text-[10px]">🌐</button>
                <button type="button" data-paper-sym="${r.symbol}" title="Calcular Lote Q e enviar à Ponte do Paper Bot" class="px-2 py-1 rounded-lg bg-[#f5b700]/20 hover:bg-[#f5b700]/30 text-[#f5b700] font-bold text-[10px]">🚀 Ordem</button>
                <a href="./chart.html?symbol=${r.symbol}" class="inline-block px-2 py-1 rounded-lg bg-[#00d992] text-[#090c10] font-extrabold text-[10px]">Chart</a>
              </td>
            </tr>
          `;
        }).join('');
      }

      if (mCards) {
        mCards.innerHTML = pageItems.map((r, idx) => {
          const rankNum = startIdx + idx + 1;
          const st = r.best.stats;
          const lv = r.liveStatus;
          const dz = lv?.decisionZone;
          const sc = r.scanner;

          return `
            <div class="bg-terminal-950 border ${lv?.directTrigger ? 'border-[#00d992]/60' : dz?.inBox ? 'border-[#f5b700]/50' : 'border-terminal-800'} rounded-2xl p-3 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <button type="button" data-curve-sym="${r.symbol}" class="text-left">
                  <span class="text-xs text-[#7c8b9e]">#${rankNum}</span>
                  <strong class="text-sm text-white ml-1 underline decoration-dotted">${r.symbol}</strong>
                  <span class="text-xs text-[#7c8b9e] ml-1">$${(0, __eqDeps.fmtPrice)(r.lastPrice)}</span>
                </button>
                <div class="flex items-center gap-1">
                  ${(0, __eqDeps.formatRangeBadge)(Math.max(sc.maxRange || 0, dz?.maxRangeLvl || 0))}
                  <span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${sc.ignitionLong >= 68 ? 'bg-[#00d992]/15 text-[#00d992]' : 'bg-terminal-850 text-[#edf2f7]'}">Scan ${sc.ignitionLong}</span>
                </div>
              </div>

              <div class="text-[10px] text-[#7c8b9e] flex justify-between">
                <span>TPS: <strong class="text-[#38bdf8]">${sc.tps1m}/s (${sc.tpsRatio}x)</strong> · OI: <strong class="${sc.effOiTrend >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(0, __eqDeps.fmtSigned)(sc.effOiTrend, 1)}</strong></span>
                <span>EXP BTC: <strong class="${sc.expBtc5m >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${(0, __eqDeps.fmtSigned)(sc.expBtc5m, 1)}</strong></span>
              </div>

              <div class="text-[10.5px] text-white font-semibold truncate">${r.best.strategy.name}</div>

              <div class="grid grid-cols-4 gap-1.5 bg-terminal-900 rounded-xl p-2 text-center border border-terminal-800 text-[11px]">
                <div><span class="text-[9px] text-[#7c8b9e] block">Retorno</span><strong class="${st.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${st.netReturnPct >= 0 ? '+' : ''}${st.netReturnPct}%</strong></div>
                <div><span class="text-[9px] text-[#7c8b9e] block">OOS 30%</span><strong class="${st.oosNetPct >= 0 ? 'text-[#38bdf8]' : 'text-[#ff4d6d]'}">${st.oosNetPct >= 0 ? '+' : ''}${st.oosNetPct}%</strong></div>
                <div><span class="text-[9px] text-[#7c8b9e] block">Win Rate</span><strong class="text-white">${st.winRate}%</strong></div>
                <div><span class="text-[9px] text-[#7c8b9e] block">PF</span><strong class="text-[#f5b700]">${st.profitFactor}</strong></div>
              </div>

              <div class="grid grid-cols-5 gap-1 pt-0.5 text-[10px]">
                <button type="button" data-dna-sym="${r.symbol}" class="py-1.5 rounded-xl bg-[#38bdf8]/15 text-[#38bdf8] font-bold">🧬 DNA</button>
                <button type="button" data-audit-sym="${r.symbol}" class="py-1.5 rounded-xl bg-terminal-850 text-white font-semibold">🔍 ${st.totalExec}</button>
                <button type="button" data-pin-sym="${r.symbol}" class="py-1.5 rounded-xl bg-[#c084fc]/20 text-[#e9d5ff] font-bold">🌐</button>
                <button type="button" data-paper-sym="${r.symbol}" class="py-1.5 rounded-xl bg-[#f5b700]/20 text-[#f5b700] font-bold">🚀 Ord</button>
                <a href="./chart.html?symbol=${r.symbol}" class="py-1.5 rounded-xl bg-[#00d992] text-[#090c10] font-extrabold text-center">Chart</a>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    return { renderResultsViews };
  };
})(window);

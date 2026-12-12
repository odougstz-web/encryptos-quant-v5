(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartAnalysis2 = function (__eqDeps) {

    function renderAiSidebar() {
      const box = document.getElementById('side-panel-ai');
      if (!box) return;

      const engVer = window.EncryptosBacktestEngine?.VERSION || '5.0.0';
      const neuralCard = document.getElementById('eq-neural-vault-card');
      let bodyWrap = document.getElementById('eq-ai-main-content');
      if (!bodyWrap) {
        bodyWrap = document.createElement('div');
        bodyWrap.id = 'eq-ai-main-content';
        bodyWrap.className = 'space-y-2.5';
        box.appendChild(bodyWrap);
      }
      if (neuralCard && neuralCard.nextSibling !== bodyWrap) {
        box.insertBefore(neuralCard, box.firstChild);
      }

      if (!__eqDeps.STATE.aiAnalyzed || !__eqDeps.STATE.aiCurrent || !__eqDeps.STATE.aiStats) {
        bodyWrap.innerHTML = `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3.5 space-y-2.5">
            <div class="text-xs font-extrabold text-white text-center">🤖 Motor IA v${(0, __eqDeps.escapeHtml)(String(engVer))} • 6 Pilares &amp; Fractal 16D</div>
            <div class="grid grid-cols-3 gap-1.5 text-[10px]">
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">Alavancagem</span>
                <select id="ai-pre-lev" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="1" ${__eqDeps.STATE.aiLeverage === 1 ? 'selected' : ''}>1x</option>
                  <option value="3" ${__eqDeps.STATE.aiLeverage === 3 ? 'selected' : ''}>3x</option>
                  <option value="5" ${__eqDeps.STATE.aiLeverage === 5 ? 'selected' : ''}>5x</option>
                  <option value="10" ${__eqDeps.STATE.aiLeverage === 10 ? 'selected' : ''}>10x</option>
                  <option value="20" ${__eqDeps.STATE.aiLeverage === 20 ? 'selected' : ''}>20x</option>
                </select>
              </div>
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">Stop Loss</span>
                <select id="ai-pre-stop" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="MARGIN_100" ${__eqDeps.STATE.aiStopMode === 'MARGIN_100' ? 'selected' : ''}>100% Marg.</option>
                  <option value="STRUCTURAL" ${__eqDeps.STATE.aiStopMode === 'STRUCTURAL' ? 'selected' : ''}>Estrutural</option>
                  <option value="FIXED_2" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 2 ? 'selected' : ''}>Fixo 2%</option>
                  <option value="FIXED_5" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 5 ? 'selected' : ''}>Fixo 5%</option>
                  <option value="FIXED_10" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 10 ? 'selected' : ''}>Fixo 10%</option>
                </select>
              </div>
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">0 a 0 (BE)</span>
                <select id="ai-pre-be" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="5" ${__eqDeps.STATE.aiBeTriggerPct === 5 ? 'selected' : ''}>+5% ➔ 0x0</option>
                  <option value="3" ${__eqDeps.STATE.aiBeTriggerPct === 3 ? 'selected' : ''}>+3% ➔ 0x0</option>
                  <option value="8" ${__eqDeps.STATE.aiBeTriggerPct === 8 ? 'selected' : ''}>+8% ➔ 0x0</option>
                  <option value="0" ${__eqDeps.STATE.aiBeTriggerPct === 0 ? 'selected' : ''}>Auto Liq1</option>
                  <option value="-1" ${__eqDeps.STATE.aiBeTriggerPct === -1 ? 'selected' : ''}>Sem BE</option>
                </select>
              </div>
            </div>
            <button type="button" id="btn-side-run-ai" class="w-full py-2.5 rounded-xl bg-white hover:bg-[#e4e4e7] text-[#050506] font-extrabold text-xs shadow-lg">
              🤖 Ler ${__eqDeps.STATE.symbol} (${__eqDeps.STATE.tf.toUpperCase()} • ${__eqDeps.STATE.aiLeverage}x)
            </button>
          </div>
        `;
        document.getElementById('ai-pre-lev')?.addEventListener('change', (ev) => { __eqDeps.STATE.aiLeverage = Number(ev.target.value) || 10; (0, __eqDeps.renderAiSidebar)(); });
        document.getElementById('ai-pre-stop')?.addEventListener('change', (ev) => {
          const v = ev.target.value;
          if (v.startsWith('FIXED_')) { __eqDeps.STATE.aiStopMode = 'FIXED_PCT'; __eqDeps.STATE.aiStopFixedPct = Number(v.split('_')[1]) || 5; }
          else { __eqDeps.STATE.aiStopMode = v; }
        });
        document.getElementById('ai-pre-be')?.addEventListener('change', (ev) => { __eqDeps.STATE.aiBeTriggerPct = Number(ev.target.value); });
        document.getElementById('btn-side-run-ai')?.addEventListener('click', () => (0, __eqDeps.runAiAnalysis)(false));
        return;
      }

      const st = __eqDeps.STATE.aiStats;
      const cur = __eqDeps.STATE.aiCurrent;
      const plan = cur.livePlan || cur.tacticalPlan;
      const rep = __eqDeps.STATE.aiRefinementReport;
      const curStopVal = __eqDeps.STATE.aiStopMode === 'FIXED_PCT' ? `FIXED_${__eqDeps.STATE.aiStopFixedPct}` : __eqDeps.STATE.aiStopMode;
      const pillarsTag = Number.isFinite(cur.sixPillarsCount) ? `🏛️ ${cur.sixPillarsCount}/6 · ` : '';

      bodyWrap.innerHTML = `
        <div class="bg-terminal-950 border ${cur.directTrigger ? 'border-[#00ff88]/55' : 'border-terminal-800'} rounded-2xl p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${cur.directTrigger ? 'badge-great' : 'badge-neutral'}">
              ${cur.directTrigger ? '🚀 GATILHO AO VIVO' : (cur.decisionZone?.label || '⏳ AGUARDANDO')}
            </span>
            <strong class="text-xs font-extrabold ${(0, __eqDeps.scoreToneText)(cur.scoreLong)}">${pillarsTag}${cur.scoreLong}/100</strong>
          </div>

          <div class="grid grid-cols-2 gap-1.5 text-[10px] pt-1">
            <select id="ai-mode-sel" class="bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-white font-bold outline-none">
              <option value="IGNITION_LONG" ${__eqDeps.STATE.aiMode === 'IGNITION_LONG' ? 'selected' : ''}>🚀 Só Long</option>
              <option value="IGNITION_BOTH" ${__eqDeps.STATE.aiMode === 'IGNITION_BOTH' ? 'selected' : ''}>⚡ Long + Short</option>
            </select>
            <select id="ai-strat-sel" class="bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-[#d4d4d8] font-bold outline-none truncate">
              ${__eqDeps.STATE.aiStrategies.slice(0, 28).map((s) => `
                <option value="${(0, __eqDeps.escapeHtml)(s.id)}" ${s.id === __eqDeps.STATE.aiSelectedStratId ? 'selected' : ''}>
                  ${(0, __eqDeps.escapeHtml)(s.strategy.name)} · ${(0, __eqDeps.escapeHtml)(s.strategy.stopLabel || '')} (${s.stats.totalExec || 0}t • ${(0, __eqDeps.fmtSigned)(s.stats.netReturnPct, 1, '%')})
                </option>
              `).join('')}
            </select>
          </div>

          <div class="grid grid-cols-3 gap-1.5 text-[10px]">
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">Alavancagem</span>
              <select id="ai-lev-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="1" ${__eqDeps.STATE.aiLeverage === 1 ? 'selected' : ''}>1x</option>
                <option value="2" ${__eqDeps.STATE.aiLeverage === 2 ? 'selected' : ''}>2x</option>
                <option value="3" ${__eqDeps.STATE.aiLeverage === 3 ? 'selected' : ''}>3x</option>
                <option value="5" ${__eqDeps.STATE.aiLeverage === 5 ? 'selected' : ''}>5x</option>
                <option value="10" ${__eqDeps.STATE.aiLeverage === 10 ? 'selected' : ''}>10x</option>
                <option value="20" ${__eqDeps.STATE.aiLeverage === 20 ? 'selected' : ''}>20x</option>
              </select>
            </div>
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">Stop Loss</span>
              <select id="ai-stop-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="MARGIN_100" ${curStopVal === 'MARGIN_100' ? 'selected' : ''}>100% Marg.</option>
                <option value="STRUCTURAL" ${curStopVal === 'STRUCTURAL' ? 'selected' : ''}>Estrutural</option>
                <option value="FIXED_2" ${curStopVal === 'FIXED_2' ? 'selected' : ''}>Fixo 2%</option>
                <option value="FIXED_3" ${curStopVal === 'FIXED_3' ? 'selected' : ''}>Fixo 3%</option>
                <option value="FIXED_5" ${curStopVal === 'FIXED_5' ? 'selected' : ''}>Fixo 5%</option>
                <option value="FIXED_10" ${curStopVal === 'FIXED_10' ? 'selected' : ''}>Fixo 10%</option>
              </select>
            </div>
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">0 a 0 (BE)</span>
              <select id="ai-be-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="5" ${__eqDeps.STATE.aiBeTriggerPct === 5 ? 'selected' : ''}>+5% ➔ 0x0</option>
                <option value="2" ${__eqDeps.STATE.aiBeTriggerPct === 2 ? 'selected' : ''}>+2% ➔ 0x0</option>
                <option value="3" ${__eqDeps.STATE.aiBeTriggerPct === 3 ? 'selected' : ''}>+3% ➔ 0x0</option>
                <option value="8" ${__eqDeps.STATE.aiBeTriggerPct === 8 ? 'selected' : ''}>+8% ➔ 0x0</option>
                <option value="10" ${__eqDeps.STATE.aiBeTriggerPct === 10 ? 'selected' : ''}>+10% ➔ 0x0</option>
                <option value="0" ${__eqDeps.STATE.aiBeTriggerPct === 0 ? 'selected' : ''}>Auto Liq1</option>
                <option value="-1" ${__eqDeps.STATE.aiBeTriggerPct === -1 ? 'selected' : ''}>Sem BE</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-4 gap-1 text-center bg-terminal-900 border border-terminal-800 rounded-xl p-2 text-[10px]">
            <div><span class="text-[9px] text-[#8a8a95] block">Win (${st.totalExec || 0}t)</span><strong class="${(0, __eqDeps.winRateToneText)(st.winRate)}">${st.winRate}%</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">${__eqDeps.STATE.aiLeverage > 1 ? `ROE ${__eqDeps.STATE.aiLeverage}x` : 'Líquido'}</span><strong class="${(0, __eqDeps.signedToneText)(st.netReturnPct, 25, 1, -1, -15)}">${(0, __eqDeps.fmtSigned)(st.netReturnPct, 1, '%')}</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">OOS 30%</span><strong class="${(0, __eqDeps.signedToneText)(st.oosNetPct, 10, 0.5, -0.5, -10)}">${(0, __eqDeps.fmtSigned)(st.oosNetPct, 1, '%')}</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">Maior</span><strong class="${(0, __eqDeps.signedToneText)(st.maxWavePct, 30, 5, 0, -1)}">+${st.maxWavePct}%</strong></div>
          </div>

          ${rep ? `
            <div class="bg-terminal-900 border border-terminal-700 rounded-xl p-2 text-[10px] text-[#e4e4e7]">
              🧬 <strong class="text-white">DNA Refinado:</strong> ${rep.beforeWinRate}% ➔ <strong class="sem-great">${rep.afterWinRate}% Win</strong> (${(0, __eqDeps.fmtSigned)(rep.beforeNet, 1, '%')} ➔ <strong class="sem-great">${(0, __eqDeps.fmtSigned)(rep.afterNet, 1, '%')}</strong>)
            </div>
          ` : ''}

          <div class="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
            <button type="button" id="btn-ai-refine-dna" class="flex-1 py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold">
              🧬 Refinar DNA
            </button>
            <button type="button" id="btn-ai-pin-master" class="flex-1 py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#d4d4d8] font-bold">
              🌐 Fixar Mestre
            </button>
          </div>
        </div>

        ${plan ? `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1.5 text-[10.5px]">
            <div class="font-extrabold text-white">🎯 PLANO DE SURF (${plan.side} • ${__eqDeps.STATE.aiLeverage}x)</div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">Entrada:</span><strong class="text-white">$${(0, __eqDeps.fmtPrice)(plan.entry)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">Stop (${plan.stopLabel || 'Estrut.'}):</span><strong class="sem-bad">$${(0, __eqDeps.fmtPrice)(plan.stop)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🛡️ ${plan.liq1Label || 'Liq 1 (BE)'}:</span><strong class="sem-good">$${(0, __eqDeps.fmtPrice)(plan.liq1)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🧲 Liq 2 (Pool):</span><strong class="sem-good">$${(0, __eqDeps.fmtPrice)(plan.liq2)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🌊 Surf Máximo:</span><strong class="sem-great">$${(0, __eqDeps.fmtPrice)(plan.target)}</strong></div>
            <div class="flex gap-1.5 pt-2">
              <button type="button" id="btn-ai-send-order" class="flex-1 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[10.5px]">
                🚀 Copiar &amp; Paper Bot
              </button>
              <button type="button" id="btn-ai-export-csv" class="px-2.5 py-2 rounded-xl bg-terminal-850 border border-terminal-700 text-[#d4d4d8] font-bold text-[10.5px]">
                ⬇️ CSV
              </button>
            </div>
          </div>
        ` : ''}

        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1 text-[10px]">
          <div class="font-bold text-[#8a8a95] uppercase">Evidências na Vela Atual (v${(0, __eqDeps.escapeHtml)(String(engVer))})</div>
          ${(cur.reasons || []).map((r) => `<div class="text-[#e4e4e7]">• ${(0, __eqDeps.escapeHtml)(r)}</div>`).join('')}
        </div>
      `;

      document.getElementById('ai-mode-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiMode = ev.target.value;
        __eqDeps.STATE.aiSelectedStratId = null;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-strat-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiSelectedStratId = ev.target.value;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-lev-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiLeverage = Number(ev.target.value) || 10;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-stop-sel')?.addEventListener('change', (ev) => {
        const v = ev.target.value;
        if (v.startsWith('FIXED_')) { __eqDeps.STATE.aiStopMode = 'FIXED_PCT'; __eqDeps.STATE.aiStopFixedPct = Number(v.split('_')[1]) || 5; }
        else { __eqDeps.STATE.aiStopMode = v; }
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-be-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiBeTriggerPct = Number(ev.target.value);
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('btn-ai-refine-dna')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        if (!eng?.refineStrategyDna || !__eqDeps.STATE.aiOptResult) return;
        const activeCfg = {
          leverage: __eqDeps.STATE.aiLeverage,
          stopMode: __eqDeps.STATE.aiStopMode,
          stopFixedPct: __eqDeps.STATE.aiStopFixedPct,
          beTriggerPct: __eqDeps.STATE.aiBeTriggerPct
        };
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult.best;
        const res = eng.refineStrategyDna(currentStrat, __eqDeps.STATE.aiOptResult.features, __eqDeps.STATE.symbol, activeCfg);
        if (!res.ok || !res.refined) {
          (0, __eqDeps.showToast)(res.reason || 'Estratégia atual já está otimizada!', 'info');
          return;
        }
        __eqDeps.STATE.aiRefinementReport = res.report;
        eng.saveStrategyToVault?.(res.refined, { symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, stats: res.refined.stats });
        __eqDeps.STATE.aiStrategies.unshift(res.refined);
        __eqDeps.STATE.aiSelectedStratId = res.refined.id;
        __eqDeps.STATE.aiSignals = res.refined.signals;
        __eqDeps.STATE.aiStats = res.refined.stats;
        __eqDeps.STATE.aiCurrent = eng.evaluateLiveStatus(res.refined, __eqDeps.STATE.aiOptResult.features, {
          symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, mode: __eqDeps.STATE.aiMode, walls: __eqDeps.STATE.walls, eqhEql: __eqDeps.STATE.eqhEql, config: activeCfg
        });
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.renderAiPriceLines)();
        (0, __eqDeps.renderAiSidebar)();
        (0, __eqDeps.showToast)(`🧬 DNA Refinado: Win ${res.report.afterWinRate}% (${(0, __eqDeps.fmtSigned)(res.report.afterNet, 1, '%')})!`, 'ok');
      });
      document.getElementById('btn-ai-pin-master')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult?.best;
        if (!eng?.setGlobalPanelStrategy || !currentStrat) return;
        eng.setGlobalPanelStrategy(currentStrat, {
          symbol: __eqDeps.STATE.symbol,
          tf: __eqDeps.STATE.tf,
          stats: currentStrat.stats,
          customName: `⭐ ${__eqDeps.STATE.symbol.replace('USDT', '')} (${__eqDeps.STATE.tf}) · ${currentStrat.strategy.stopLabel}`
        });
        (0, __eqDeps.showToast)(`🌐 Estratégia replicada como Mestre em todo o Painel!`, 'ok');
      });
      document.getElementById('btn-ai-send-order')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        if (!eng?.calculateDeterministicOrder || !plan) return;
        const ord = eng.calculateDeterministicOrder(plan, __eqDeps.STATE.symbol, __eqDeps.STATE.tf);
        if (ord?.text) (0, __eqDeps.copyTextSafe)(ord.text, `🚀 Ordem ${__eqDeps.STATE.symbol} (Q=${ord.qtyFmt}) enviada ao Paper Bot!`);
      });
      document.getElementById('btn-ai-export-csv')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult?.best;
        if (!eng?.exportSignalsCsv || !currentStrat) return;
        const csv = eng.exportSignalsCsv(__eqDeps.STATE.symbol, __eqDeps.STATE.tf, currentStrat);
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `signals_${__eqDeps.STATE.symbol}_${__eqDeps.STATE.tf}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1200);
      });
    }

    return { renderAiSidebar };
  };
})(window);
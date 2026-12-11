(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestAudit = function (__eqDeps) {

function openTradeAuditModal(sym, autoRunDna = false) {
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      if (!item) return;
      __eqDeps.STATE.activeAuditSym = sym;
      document.getElementById('modal-dna-box')?.classList.add('hidden');
      const sc = item.scanner;
      document.getElementById('modal-sym-title').textContent = `${item.symbol} (${item.tf.toUpperCase()} • ${__eqDeps.STATE.leverage}x) — ${item.best.strategy.name}`;
      document.getElementById('modal-sym-sub').textContent = `Retorno: ${item.best.stats.netReturnPct >= 0 ? '+' : ''}${item.best.stats.netReturnPct}% • OOS 30%: ${item.best.stats.oosNetPct >= 0 ? '+' : ''}${item.best.stats.oosNetPct}% • Win ${item.best.stats.winRate}% • PF ${item.best.stats.profitFactor}`;
      document.getElementById('modal-scanner-snap').innerHTML = `Score <strong>${sc.ignitionLong}/100</strong> · TPS <strong>${sc.tps1m}/s (${sc.tpsRatio}x)</strong> · OI <strong>${(0, __eqDeps.fmtSigned)(sc.effOiTrend, 2)}</strong> · BTC <strong>${(0, __eqDeps.fmtSigned)(sc.expBtc5m, 1)}</strong>`;
      (0, __eqDeps.renderModalTradesList)(item.best.signals);
      document.getElementById('trades-modal')?.classList.remove('hidden');
      if (autoRunDna) (0, __eqDeps.runDnaRefinementForActiveModalCoin)();
    }

function renderModalTradesList(signals) {
      const sigs = [...(signals || [])].reverse();
      document.getElementById('modal-trades-list').innerHTML = sigs.length
        ? sigs.map((s) => {
            const dt = new Date(s.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            const col = s.outcome === 'WIN' ? 'sem-great' : s.outcome === 'BE' ? 'sem-neutral' : 'sem-bad';
            return `
              <div class="flex items-center justify-between bg-terminal-950 border border-terminal-800 rounded-xl px-3 py-2">
                <div>
                  <div class="flex items-center gap-2">
                    <strong class="${s.side === 'LONG' ? 'sem-good' : 'sem-bad'}">${s.side}</strong>
                    <span class="px-1.5 py-0.2 rounded bg-terminal-850 text-[9.5px] text-[#d4d4d8]">${s.inOutSample || 'IS'}</span>
                    <span class="text-[#8a8a95] text-[10px]">${dt}</span>
                  </div>
                  <div class="text-[10px] text-[#8a8a95] mt-0.5">Ent $${(0, __eqDeps.fmtPrice)(s.entry)} · Stop $${(0, __eqDeps.fmtPrice)(s.stop)} · BE $${(0, __eqDeps.fmtPrice)(s.liq1)} · Surf $${(0, __eqDeps.fmtPrice)(s.target)}</div>
                </div>
                <strong class="${col}">${s.outcome} (${s.resultPct >= 0 ? '+' : ''}${s.resultPct}%)</strong>
              </div>
            `;
          }).join('')
        : '<div class="text-center text-[#8a8a95] py-6">Nenhuma operação fechada nesta janela.</div>';
    }

function runDnaRefinementForActiveModalCoin() {
      const sym = __eqDeps.STATE.activeAuditSym;
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      const features = __eqDeps.STATE.featuresBySym[sym];
      const engine = window.EncryptosBacktestEngine;
      const dnaBox = document.getElementById('modal-dna-box');
      if (!item || !dnaBox || !engine?.refineStrategyDna) return;
      if (!Array.isArray(features) || features.length < 35) return;

      const res = engine.refineStrategyDna(item.best, features, sym, {
        leverage: __eqDeps.STATE.leverage, stopMode: __eqDeps.STATE.stopMode, stopFixedPct: __eqDeps.STATE.stopFixedPct, beTriggerPct: __eqDeps.STATE.beTriggerPct
      });
      dnaBox.classList.remove('hidden');
      if (!res.ok || !res.refined) {
        dnaBox.innerHTML = `<div class="sem-warn">🧬 ${res.reason || 'Estratégia atual já é a ótima.'}</div>`;
        return;
      }
      const rep = res.report;
      dnaBox.innerHTML = `
        <div class="flex justify-between"><strong class="text-white">🧬 DNA Refinado (${res.refined.strategy.name})</strong><span class="sem-great">${rep.beforeWinRate}% ➔ ${rep.afterWinRate}% Win</span></div>
        <div class="text-[10px] text-[#a1a1aa]">Filtros: <strong class="text-white">${(rep.addedTags || []).join(' + ') || 'Ajuste Surf'}</strong></div>
        <div class="flex justify-end gap-2">
          <button type="button" id="btn-dna-apply-coin" class="px-3 py-1.5 rounded-lg bg-[#00ff88] text-[#050506] font-extrabold">✅ Aplicar</button>
        </div>
      `;
      document.getElementById('btn-dna-apply-coin')?.addEventListener('click', () => {
        item.best = res.refined;
        (0, __eqDeps.renderModalTradesList)(item.best.signals);
        (0, __eqDeps.renderBatchKpis)();
        (0, __eqDeps.renderEquityCurveCanvas)();
        (0, __eqDeps.renderResultsViews)();
        (0, __eqDeps.showToast)(`🧬 DNA aplicado em ${sym}!`, 'ok');
      });
    }

function sendOrderToPaperBotBridge(sym) {
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      const plan = item?.liveStatus?.livePlan || item?.liveStatus?.tacticalPlan;
      if (!plan) { (0, __eqDeps.showToast)('Plano tático indisponível.', 'err'); return; }
      const cap = Math.max(50, Number(document.getElementById('inp-capital')?.value) || __eqDeps.STATE.capitalUsd || 10000);
      const ord = window.EncryptosBacktestEngine.calculateDeterministicOrder(plan, sym, item.tf, cap);
      if (ord?.text) (0, __eqDeps.copyTextSafe)(ord.text, `🚀 Ordem ${sym} (${__eqDeps.STATE.leverage}x · Q=${ord.qtyFmt}) enviada ao Paper Bot!`);
    }

function exportUnifiedRankingCsv() {
      if (!__eqDeps.STATE.results.length) { (0, __eqDeps.showToast)('Rode um lote primeiro.', 'info'); return; }
      const hdr = ['Rank', 'Ativo', 'TF', 'Alavancagem', 'StopMode', 'BE_Pct', 'Preco', 'Score', 'Estrategia', 'Trades', 'WinRate', 'Retorno_ROE_Pct', 'OOS_30_Pct', 'PF', 'Maior_Onda'];
      const rows = (0, __eqDeps.getFilteredAndSortedResults)().map((r, i) => {
        const s = r.best.stats, sc = r.scanner;
        return [i + 1, r.symbol, r.tf, __eqDeps.STATE.leverage + 'x', __eqDeps.STATE.stopMode, __eqDeps.STATE.beTriggerPct, (0, __eqDeps.fmtPrice)(r.lastPrice), sc.ignitionLong || 0, `"${r.best.strategy.name}"`, s.totalExec, s.winRate, s.netReturnPct, s.oosNetPct, s.profitFactor, s.maxWavePct].join(',');
      });
      const blob = new Blob(['\uFEFF' + [hdr.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `encryptos_backtest_${__eqDeps.STATE.leverage}x_${__eqDeps.STATE.tf}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      (0, __eqDeps.showToast)('⬇️ Ranking exportado em .CSV!', 'ok');
    }

    return { openTradeAuditModal, renderModalTradesList, runDnaRefinementForActiveModalCoin, sendOrderToPaperBotBridge, exportUnifiedRankingCsv };
  };
})(window);

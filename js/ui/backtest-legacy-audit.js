(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyAudit = function (__eqDeps) {

function openTradeAuditModal(sym, autoRunDna = false) {
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      if (!item) return;
      __eqDeps.STATE.activeAuditSym = sym;
      __eqDeps.STATE.lastDnaCandidate = null;
      document.getElementById('modal-dna-box')?.classList.add('hidden');

      const sc = item.scanner;
      document.getElementById('modal-sym-title').textContent = `${item.symbol} (${item.tf.toUpperCase()}) — ${item.best.strategy.name}`;
      document.getElementById('modal-sym-sub').textContent = `Retorno Líq: ${item.best.stats.netReturnPct >= 0 ? '+' : ''}${item.best.stats.netReturnPct}% • OOS 30%: ${item.best.stats.oosNetPct >= 0 ? '+' : ''}${item.best.stats.oosNetPct}% • Win ${item.best.stats.winRate}% • PF ${item.best.stats.profitFactor}`;

      document.getElementById('modal-scanner-snap').innerHTML =
        `<strong class="text-[#38bdf8]">📡 Scanner Live:</strong> Score <strong>${sc.ignitionLong}/100</strong> | TPS: <strong>${sc.tps1m}/s (${sc.tpsRatio}x)</strong> | OI: <strong>${(0, __eqDeps.fmtSigned)(sc.effOiTrend, 2)}</strong> | LSR: <strong>${sc.lsrCurr ?? '--'}</strong> | BTC: <strong>${(0, __eqDeps.fmtSigned)(sc.expBtc5m, 1)}</strong> | Range: <strong>R${sc.maxRange || 0}</strong>`;

      (0, __eqDeps.renderModalTradesList)(item.best.signals);
      document.getElementById('trades-modal')?.classList.remove('hidden');

      if (autoRunDna) {
        (0, __eqDeps.runDnaRefinementForActiveModalCoin)();
      }
    }

function renderModalTradesList(signals) {
      const sigs = [...(signals || [])].reverse();
      document.getElementById('modal-trades-list').innerHTML = sigs.length
        ? sigs.map((s) => {
            const dt = new Date(s.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            const col = s.outcome === 'WIN' ? 'text-[#00d992]' : s.outcome === 'BE' ? 'text-[#38bdf8]' : 'text-[#ff4d6d]';
            return `
              <div class="flex items-center justify-between bg-terminal-950 border border-terminal-800 rounded-xl px-3 py-2">
                <div>
                  <div class="flex items-center gap-2">
                    <strong class="${s.side === 'LONG' ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${s.side}</strong>
                    <span class="px-1.5 py-0.2 rounded bg-terminal-850 text-[9.5px] ${s.inOutSample === 'OOS' ? 'text-[#38bdf8] font-bold' : 'text-[#7c8b9e]'}">${s.inOutSample || 'IS'}</span>
                    <span class="text-[#f5b700] text-[10px]">${s.setupTag || 'IGN'}</span>
                    <span class="text-[#7c8b9e] text-[10px]">${dt}</span>
                  </div>
                  <div class="text-[10px] text-[#7c8b9e] mt-0.5">Ent $${(0, __eqDeps.fmtPrice)(s.entry)} · Stop $${(0, __eqDeps.fmtPrice)(s.stop)} · Liq1 $${(0, __eqDeps.fmtPrice)(s.liq1)} · Surf $${(0, __eqDeps.fmtPrice)(s.target)}</div>
                </div>
                <strong class="${col}">${s.outcome} (${s.resultPct >= 0 ? '+' : ''}${s.resultPct}%)</strong>
              </div>
            `;
          }).join('')
        : '<div class="text-center text-[#7c8b9e] py-6">Nenhuma operação fechada nesta janela.</div>';
    }

function runDnaRefinementForActiveModalCoin() {
      const sym = __eqDeps.STATE.activeAuditSym;
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      const features = __eqDeps.STATE.featuresBySym[sym];
      const engine = window.EncryptosBacktestEngine;
      const dnaBox = document.getElementById('modal-dna-box');
      if (!item || !dnaBox || !engine?.refineStrategyDna) return;

      if (!Array.isArray(features) || features.length < 35) {
        (0, __eqDeps.showToast)('Rode o lote novamente para carregar as features desta moeda.', 'info');
        return;
      }

      const res = engine.refineStrategyDna(item.best, features, sym);
      dnaBox.classList.remove('hidden');

      if (!res.ok || !res.refined) {
        dnaBox.innerHTML = `<div class="text-[#f5b700]">🧬 ${res.reason || 'A estratégia atual já é a configuração ótima para esta janela.'}</div>`;
        return;
      }

      __eqDeps.STATE.lastDnaCandidate = res.refined;
      const rep = res.report;
      const oosAfter = res.refined.stats.oosNetPct;

      dnaBox.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <strong class="text-[#38bdf8]">🧬 DNA Refinado Encontrado (${res.refined.strategy.name})</strong>
          <span class="text-[10px] text-[#00d992]">OOS 30%: ${oosAfter >= 0 ? '+' : ''}${oosAfter}%</span>
        </div>
        <div class="grid grid-cols-2 gap-2 bg-terminal-950 rounded-lg p-2 border border-terminal-800">
          <div>
            <span class="text-[9.5px] text-[#7c8b9e] block">ANTES</span>
            <strong>${rep.beforeWinRate}% Win</strong> (${rep.beforeWins}W/${rep.beforeLosses}L) · <span class="${rep.beforeNet >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${rep.beforeNet >= 0 ? '+' : ''}${rep.beforeNet}%</span>
          </div>
          <div>
            <span class="text-[9.5px] text-[#00d992] block">DEPOIS (DNA REFINADO)</span>
            <strong class="text-white">${rep.afterWinRate}% Win</strong> (${rep.afterWins}W/${rep.afterLosses}L) · <strong class="text-[#00d992]">${rep.afterNet >= 0 ? '+' : ''}${rep.afterNet}%</strong>
          </div>
        </div>
        <div class="text-[10px] text-[#edf2f7]">
          Filtros adicionados p/ cortar stops: <strong class="text-[#f5b700]">${(rep.addedTags || []).join(' + ') || 'Ajuste de Surf'}</strong>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button type="button" id="btn-dna-apply-coin" class="px-3 py-1.5 rounded-lg bg-[#00d992]/20 border border-[#00d992]/50 text-[#00d992] font-bold">✅ Aplicar na Moeda</button>
          <button type="button" id="btn-dna-replicate-all" class="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold">🌐 Salvar &amp; Replicar no Painel</button>
        </div>
      `;

      document.getElementById('btn-dna-apply-coin')?.addEventListener('click', () => {
        item.best = res.refined;
        if (engine.evaluateLiveStatus && __eqDeps.STATE.ctxBySym[sym]) {
          item.liveStatus = engine.evaluateLiveStatus(res.refined, features, __eqDeps.STATE.ctxBySym[sym]);
        }
        (0, __eqDeps.renderModalTradesList)(item.best.signals);
        (0, __eqDeps.renderBatchKpis)();
        (0, __eqDeps.renderEquityCurveCanvas)();
        (0, __eqDeps.renderResultsViews)();
        (0, __eqDeps.showToast)(`🧬 DNA refinado aplicado em ${sym}!`, 'ok');
      });

      document.getElementById('btn-dna-replicate-all')?.addEventListener('click', () => {
        item.best = res.refined;
        engine.setGlobalPanelStrategy?.(res.refined, {
          symbol: sym,
          tf: item.tf,
          stats: res.refined.stats,
          customName: `🧬 ${sym.replace('USDT', '')} DNA (${item.tf}) · ${res.refined.strategy.stopLabel}`
        });
        (0, __eqDeps.refreshVaultAndMasterUI)();
        (0, __eqDeps.renderBatchKpis)();
        (0, __eqDeps.renderResultsViews)();
        (0, __eqDeps.showToast)(`🌐 DNA refinado de ${sym} salvo no Cofre e replicado para TODO o Painel!`, 'ok');
      });
    }

function sendOrderToPaperBotBridge(sym) {
      const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
      const plan = item?.liveStatus?.livePlan || item?.liveStatus?.tacticalPlan;
      if (!plan) {
        (0, __eqDeps.showToast)('Plano tático indisponível para este ativo.', 'err');
        return;
      }
      const cap = Math.max(50, Number(document.getElementById('inp-capital')?.value) || __eqDeps.STATE.capitalUsd || 10000);
      const ord = window.EncryptosBacktestEngine.calculateDeterministicOrder(plan, sym, item.tf, cap);
      if (ord && ord.text) {
        (0, __eqDeps.copyTextSafe)(ord.text, `🚀 Ordem de ${sym} (Q=${ord.qtyFmt || ord.payload?.qty}) copiada e enviada p/ o Paper Bot!`);
      }
    }

function downloadCsvFile(filename, content) {
      const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    }

function exportUnifiedRankingCsv() {
      if (!__eqDeps.STATE.results.length) { (0, __eqDeps.showToast)('Rode um lote primeiro para exportar.', 'info'); return; }
      const hdr = ['Rank', 'Ativo', 'TF', 'Preco', 'Scanner_Score_4Pilares', 'Range_Max', 'TPS_1m', 'TPS_Ratio', 'OI_Trend', 'EXP_BTC', 'Gatilho_Ativo', 'Estrategia_Campea', 'Trades', 'WinRate_Pct', 'Retorno_Liq_Pct', 'OOS_30_Pct', 'Profit_Factor', 'Max_DD_Pct', 'Maior_Onda_Pct'];
      const rows = (0, __eqDeps.getFilteredAndSortedResults)().map((r, i) => {
        const s = r.best.stats, sc = r.scanner;
        return [
          i + 1, r.symbol, r.tf, (0, __eqDeps.fmtPrice)(r.lastPrice),
          sc.ignitionLong || 0, sc.maxRange || 0, sc.tps1m || 0, sc.tpsRatio || 0, sc.effOiTrend || 0, sc.expBtc5m || 0,
          r.liveStatus?.directTrigger ? 'SIM' : 'NAO',
          `"${r.best.strategy.name}"`,
          s.totalExec, s.winRate, s.netReturnPct, s.oosNetPct, s.profitFactor, s.maxDrawdownPct, s.maxWavePct
        ].join(',');
      });
      (0, __eqDeps.downloadCsvFile)(`encryptos_scanner_backtest_${__eqDeps.STATE.tf}_${Date.now()}.csv`, [hdr.join(','), ...rows].join('\n'));
      (0, __eqDeps.showToast)('⬇️ Ranking Scanner + Backtest exportado em .CSV!', 'ok');
    }

function exportAllBatchTradesCsv() {
      if (!__eqDeps.STATE.results.length) { (0, __eqDeps.showToast)('Rode um lote primeiro para exportar.', 'info'); return; }
      const hdr = ['Ativo', 'TF', 'Amostra', 'Data_ISO', 'Lado', 'Setup', 'Entrada', 'Stop', 'Liq1_BE', 'Liq2', 'Alvo_Surf', 'Resultado', 'Retorno_Liq_Pct'];
      const rows = [];
      for (const r of __eqDeps.STATE.results) {
        for (const s of r.best.signals) {
          rows.push([
            r.symbol, r.tf, s.inOutSample || 'IS', new Date(s.time * 1000).toISOString(),
            s.side, s.setupTag || 'IGN', (0, __eqDeps.fmtPrice)(s.entry), (0, __eqDeps.fmtPrice)(s.stop), (0, __eqDeps.fmtPrice)(s.liq1), (0, __eqDeps.fmtPrice)(s.liq2), (0, __eqDeps.fmtPrice)(s.target),
            s.outcome, s.resultPct
          ].join(','));
        }
      }
      (0, __eqDeps.downloadCsvFile)(`encryptos_batch_trades_${__eqDeps.STATE.tf}_${Date.now()}.csv`, [hdr.join(','), ...rows].join('\n'));
      (0, __eqDeps.showToast)(`⬇️ ${rows.length} trades exportados em .CSV!`, 'ok');
    }

    return { openTradeAuditModal, renderModalTradesList, runDnaRefinementForActiveModalCoin, sendOrderToPaperBotBridge, downloadCsvFile, exportUnifiedRankingCsv, exportAllBatchTradesCsv };
  };
})(window);

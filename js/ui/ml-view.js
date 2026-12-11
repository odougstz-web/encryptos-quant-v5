(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.mlView = function (__eqDeps) {

function renderMlSidebar() {
      const box = document.getElementById('side-panel-ml');
      if (!box) return;
      const snap = __eqDeps.STATE.mlSelectedSnapshot;
      const wins = __eqDeps.STATE.mlDataset.filter((d) => d.label === 1).length;

      let liveProb = null;
      if (__eqDeps.STATE.mlModel && window.EncryptosBacktestEngine && __eqDeps.STATE.candles.length >= 35) {
        const feats = window.EncryptosBacktestEngine.buildFeatureMatrix({
          symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, candles: __eqDeps.STATE.candles,
          btcCandles: __eqDeps.STATE.btcCandles, oiPoints: __eqDeps.STATE.oiPoints, lsrPoints: __eqDeps.STATE.lsrPoints
        });
        if (feats.length) liveProb = (0, __eqDeps.scoreSampleWithMlModel)((0, __eqDeps.extractMlFeatureVecFromBar)(feats, feats.length - 1));
      }

      box.innerHTML = `
        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-2">
          <div class="flex items-center justify-between">
            <strong class="text-white">🧬 Inspetor &amp; Dataset ML</strong>
            <span class="px-2 py-0.5 rounded bg-terminal-850 text-[#d4d4d8] border border-terminal-700 text-[10px]">${__eqDeps.STATE.mlDataset.length} (${wins} Gains)</span>
          </div>
          <div class="text-[10.5px] text-[#8a8a95]">
            Toque em qualquer candle do gráfico para inspecionar ou mine automaticamente.
          </div>
          ${__eqDeps.STATE.mlModel ? `
            <div class="bg-terminal-900 border border-terminal-700 rounded-xl p-2 flex justify-between items-center text-[10.5px]">
              <span>Prob. ML Atual: <strong class="${(0, __eqDeps.scoreToneText)(liveProb ?? 50)} text-xs">${liveProb !== null ? liveProb + '%' : '--'}</strong></span>
              <span class="text-[#8a8a95]">Acc: <strong class="${(0, __eqDeps.winRateToneText)(__eqDeps.STATE.mlModel.accuracy)}">${__eqDeps.STATE.mlModel.accuracy}%</strong></span>
            </div>
          ` : ''}
          <div class="grid grid-cols-2 gap-1.5 pt-1 text-[10px]">
            <button type="button" id="btn-side-ml-mine" class="py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold">⚡ Minerar</button>
            <button type="button" id="btn-side-ml-train" class="py-1.5 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">🧠 Treinar ML</button>
          </div>
          <button type="button" id="btn-side-ml-open-ws" class="w-full py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 text-[#d4d4d8] font-bold text-[10px]">
            🖥️ Abrir Laboratório ML (.CSV / .JSON)
          </button>
        </div>

        ${snap ? `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1.5 text-[10.5px]">
            <div class="flex justify-between">
              <strong class="text-white">${snap.symbol} (${snap.tf.toUpperCase()})</strong>
              <span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold ${snap.label ? 'badge-great' : 'badge-bad'}">
                ${snap.label ? `GAIN +${snap.mfePct}% (${snap.mfeR}R)` : `RUÍDO (-${snap.maeR}R)`}
              </span>
            </div>
            <div class="text-[#8a8a95] text-[10px]">${new Date(snap.time * 1000).toLocaleString('pt-BR')} · $${(0, __eqDeps.fmtPrice)(snap.price)}</div>
            <div class="grid grid-cols-2 gap-1 text-[10px] pt-1">
              <div>TPS Jump: <strong class="${(0, __eqDeps.signedToneText)(snap.tpsJump, 2.0, 1.35, 0.9, 0.6)}">${snap.tpsJump}x</strong></div>
              <div>CVD 4v: <strong class="${(0, __eqDeps.signedToneText)(snap.cvdPct, 4, 0.5, -0.5, -3)}">${(0, __eqDeps.fmtSigned)(snap.cvdPct, 1, '%')}</strong></div>
              <div>EXP BTC: <strong class="${(0, __eqDeps.signedToneText)(snap.expBtc, 4, 0.3, -0.3, -3)}">${(0, __eqDeps.fmtSigned)(snap.expBtc, 1)}</strong></div>
              <div>Range / RSI: <strong class="text-white">R${snap.rangeLvl} / ${snap.rsi}</strong></div>
            </div>
            <button type="button" id="btn-side-ml-add-one" class="w-full mt-1.5 py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-[10.5px]">
              ➕ Adicionar Vela ao Dataset
            </button>
          </div>
        ` : ''}
      `;

      document.getElementById('btn-side-ml-mine')?.addEventListener('click', __eqDeps.autoMineCurrentChartToMl);
      document.getElementById('btn-side-ml-train')?.addEventListener('click', __eqDeps.trainLogisticMlModel);
      document.getElementById('btn-side-ml-open-ws')?.addEventListener('click', () => {
        (0, __eqDeps.renderMlWorkspaceModal)();
        document.getElementById('ml-workspace-modal')?.classList.remove('hidden');
      });
      document.getElementById('btn-side-ml-add-one')?.addEventListener('click', () => {
        if (!snap) return;
        __eqDeps.STATE.mlDataset = __eqDeps.STATE.mlDataset.filter((d) => d.id !== snap.id);
        __eqDeps.STATE.mlDataset.push(snap);
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, __eqDeps.STATE.mlDataset);
        (0, __eqDeps.renderMlSidebar)();
        (0, __eqDeps.showToast)('🧬 Vela salva no Dataset ML!', 'ok');
      });
    }

function renderMlWorkspaceModal() {
      const body = document.getElementById('ml-ws-body');
      if (!body) return;
      const ds = [...__eqDeps.STATE.mlDataset].reverse();
      const wins = ds.filter((d) => d.label === 1).length;

      body.innerHTML = `
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
          <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Total de Velas</span><strong class="text-base text-white">${ds.length}</strong></div>
          <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Explosões (Label 1)</span><strong class="text-base sem-great">${wins}</strong></div>
          <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Acurácia Modelo</span><strong class="text-base ${__eqDeps.STATE.mlModel ? (0, __eqDeps.winRateToneText)(__eqDeps.STATE.mlModel.accuracy) : 'sem-neutral'}">${__eqDeps.STATE.mlModel ? `${__eqDeps.STATE.mlModel.accuracy}%` : 'Não treinado'}</strong></div>
          <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3 flex items-center justify-between">
            <span class="text-[10px] text-[#8a8a95]">Limpar Dataset</span>
            <button type="button" id="btn-ml-ws-clear" class="px-2.5 py-1 rounded-lg badge-bad font-bold text-[11px]">🗑️ Limpar</button>
          </div>
        </div>

        <div class="bg-terminal-900 border border-terminal-800 rounded-2xl overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-[11px] tabular-nums">
              <thead>
                <tr class="border-b border-terminal-800 bg-terminal-950 text-[#8a8a95] text-[10px]">
                  <th class="py-2.5 px-3">Ativo / TF</th>
                  <th class="py-2.5 px-2.5">Data</th>
                  <th class="py-2.5 px-2.5">TPS / CVD / BTC</th>
                  <th class="py-2.5 px-2.5">Range / RSI</th>
                  <th class="py-2.5 px-2.5">Onda Pós (MFE)</th>
                  <th class="py-2.5 px-3 text-right">Rótulo ML</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-terminal-800/70">
                ${ds.slice(0, 80).map((d) => `
                  <tr>
                    <td class="py-2 px-3 font-bold text-white">${(0, __eqDeps.escapeHtml)(d.symbol)} <span class="text-[#8a8a95]">${d.tf.toUpperCase()}</span></td>
                    <td class="py-2 px-2.5 text-[#8a8a95]">${new Date(d.time * 1000).toLocaleString('pt-BR')}</td>
                    <td class="py-2 px-2.5">${d.tpsJump}x · ${(0, __eqDeps.fmtSigned)(d.cvdPct, 1, '%')} · ${(0, __eqDeps.fmtSigned)(d.expBtc, 1)}</td>
                    <td class="py-2 px-2.5">R${d.rangeLvl} · RSI ${d.rsi}</td>
                    <td class="py-2 px-2.5 sem-great font-bold">+${d.mfePct}% (${d.mfeR}R)</td>
                    <td class="py-2 px-3 text-right font-extrabold ${d.label ? 'sem-great' : 'sem-bad'}">${d.label ? '1 (GAIN)' : '0 (STOP)'}</td>
                  </tr>
                `).join('') || '<tr><td colspan="6" class="py-6 text-center text-[#8a8a95]">Clique em "⚡ Auto-Minerar" acima para popular o Dataset!</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;

      document.getElementById('btn-ml-ws-clear')?.addEventListener('click', () => {
        __eqDeps.STATE.mlDataset = [];
        __eqDeps.STATE.mlModel = null;
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, []);
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_MODEL_KEY, null);
        (0, __eqDeps.renderMlWorkspaceModal)();
        (0, __eqDeps.renderMlSidebar)();
        (0, __eqDeps.showToast)('🗑️ Dataset ML limpo.', 'info');
      });
    }

function exportMlDataset(format) {
      if (!__eqDeps.STATE.mlDataset.length) { (0, __eqDeps.showToast)('Dataset vazio. Mine o gráfico primeiro.', 'info'); return; }
      let content = '', mime = 'application/json', ext = 'json';
      if (format === 'csv') {
        const hdr = ['id', 'symbol', 'tf', 'time', 'price', 'rsi', 'tpsJump', 'cvdPct', 'expBtc', 'rangeLvl', 'mfePct', 'mfeR', 'maeR', 'label'];
        const rows = __eqDeps.STATE.mlDataset.map((d) => hdr.map((k) => d[k]).join(','));
        content = '\uFEFF' + [hdr.join(','), ...rows].join('\n');
        mime = 'text/csv;charset=utf-8;';
        ext = 'csv';
      } else {
        content = JSON.stringify({ model: __eqDeps.STATE.mlModel, count: __eqDeps.STATE.mlDataset.length, dataset: __eqDeps.STATE.mlDataset }, null, 2);
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `encryptos_ml_candles_${Date.now()}.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    }

    return { renderMlSidebar, renderMlWorkspaceModal, exportMlDataset };
  };
})(window);

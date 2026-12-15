/**
 * ENCRYPTOS QUANT v5 — VIEW DO LABORATÓRIO ML POR VELA & DATASET 16D (SUPERGRÁFICO)
 * Arquivo Oficial: js/ui/ml-view.js (v5.0.1)
 * Contrato Global: window.EncryptosParts.mlView(__chartDeps)
 * Padrão IIFE Zero-Build • 100% Safari iOS Safe (Zero alert/confirm, inputs 16px) • Stealth Carbono
 *
 * Responsabilidades:
 *  1. Destravar a inicialização de js/ui/chart-app.js expondo { renderMlSidebar, renderMlWorkspaceModal, exportMlDataset };
 *  2. Exibir na aba lateral (#side-panel-ml) o inspetor tático da vela clicada, controles de horizonte/alvo R,
 *     probabilidade do modelo local + Cérebro Real 16D (vec16 canônico) e botões de rotulagem manual (Gain / Trap);
 *  3. Renderizar o Workspace Expandido (#ml-workspace-modal) responsivo (Cards Mobile / Tabela Desktop) com
 *     pesos aprendidos, auditoria de amostras e exportação limpa em .CSV e .JSON.
 */
(function (root) {
  'use strict';

  root.EncryptosParts = root.EncryptosParts || {};

  root.EncryptosParts.mlView = function (__eqDeps) {
    var VEC8_LABELS = [
      'OI_Fluxo',
      'LSR_Squeeze',
      'Salto_TPS',
      'CVD_4v',
      'EXP_BTC',
      'Causa_Coil',
      'RSI_Saudavel',
      'Sweep_SaidaCaixa'
    ];

    var VEC16_CANONICAL_NAMES = [
      '00 · OI_Fluxo',
      '01 · LSR_Squeeze',
      '02 · Compressao_R3_R5',
      '03 · Salto_TPS_HFT',
      '04 · CVD_Agressor_4v',
      '05 · Forca_vs_BTC',
      '06 · Sweep_Reload_LPS',
      '07 · Saida_Caixa_SOS',
      '08 · Fechamento_AntiTrap',
      '09 · Proximidade_Base_ATR',
      '10 · Aceleracao_EXP_USD',
      '11 · RSI_Saudavel',
      '12 · Regime_BTC_Seguro',
      '13 · Ima_vs_Vacuo_Liquidez',
      '14 · Expansao_Volume',
      '15 · Alinhamento_EMAs'
    ];

    /* =======================================================================
     * 1. UTILITÁRIOS DE LEITURA 16D, PERSISTÊNCIA E FORMATAÇÃO SEMÂNTICA
     * ======================================================================= */
    function fmtDateShort(sec) {
      if (!Number.isFinite(Number(sec)) || Number(sec) <= 0) return '--';
      try {
        return new Date(Number(sec) * 1000).toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        });
      } catch (_) {
        return '--';
      }
    }

    function persistDatasetSafe() {
      var st = __eqDeps.STATE;
      if (Array.isArray(st.mlDataset) && st.mlDataset.length > 1500) {
        st.mlDataset = st.mlDataset.slice(-1500);
      }
      (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, st.mlDataset || []);
    }

    /**
     * Calcula sob demanda o vetor canônico 16D (vec16) e a predição do Cérebro Real 16D para a vela selecionada.
     */
    function resolveCanonical16ForTime(candleTime) {
      if (!Number.isFinite(Number(candleTime))) return null;
      var st = __eqDeps.STATE;
      var eng = root.EncryptosBacktestEngine;
      if (!eng || typeof eng.buildFeatureMatrix !== 'function' || !Array.isArray(st.candles) || st.candles.length < 35) {
        return null;
      }
      try {
        var feats = (st.aiOptResult && Array.isArray(st.aiOptResult.features) && st.aiOptResult.features.length === st.candles.length)
          ? st.aiOptResult.features
          : eng.buildFeatureMatrix({
              symbol: st.symbol,
              tf: st.tf,
              candles: st.candles,
              btcCandles: st.btcCandles,
              oiPoints: st.oiPoints,
              lsrPoints: st.lsrPoints,
              fundingRate: st.fundingRate,
              eassetsSnapshot: st.eassetsMap ? (st.eassetsMap[st.symbol] || null) : null,
              timelineRows: st.timelineMap ? (st.timelineMap[st.symbol] || []) : []
            });

        var row = null;
        for (var i = 0; i < feats.length; i++) {
          if (feats[i] && feats[i].time === Number(candleTime)) {
            row = feats[i];
            break;
          }
        }
        if (!row) return null;

        var vec16 = null;
        if (root.EncryptosRealML && typeof root.EncryptosRealML.encodeEngineFeature16 === 'function') {
          vec16 = root.EncryptosRealML.encodeEngineFeature16(row);
        } else if (root.EncryptosFeature16 && typeof root.EncryptosFeature16.createCanonicalEncoder === 'function') {
          var clampFn = function (v) {
            var n = Number(v);
            return !Number.isFinite(n) ? 0 : (n < -1 ? -1 : (n > 1 ? 1 : Number(n.toFixed(4))));
          };
          vec16 = root.EncryptosFeature16.createCanonicalEncoder({ clamp: clampFn })(row);
        }

        var realPred = (root.EncryptosRealML && typeof root.EncryptosRealML.predictWithTrainedBrain === 'function')
          ? root.EncryptosRealML.predictWithTrainedBrain(row)
          : null;

        return { feature: row, vec16: vec16, realPred: realPred };
      } catch (_) {
        return null;
      }
    }

    function upsertSelectedSnapshot(forcedLabel) {
      var st = __eqDeps.STATE;
      var snap = st.mlSelectedSnapshot;
      if (!snap || !snap.id) {
        (0, __eqDeps.showToast)('Toque primeiro em uma vela do gráfico para inspecionar.', 'info');
        return;
      }
      var nextLabel = forcedLabel === 1 ? 1 : (forcedLabel === 0 ? 0 : (snap.label ? 1 : 0));
      var c16 = resolveCanonical16ForTime(snap.time);
      var record = Object.assign({}, snap, {
        label: nextLabel,
        vec16: (c16 && Array.isArray(c16.vec16) && c16.vec16.length === 16) ? c16.vec16 : (snap.vec16 || undefined),
        savedAt: Date.now()
      });

      st.mlSelectedSnapshot = record;
      if (!Array.isArray(st.mlDataset)) st.mlDataset = [];
      var existingIdx = st.mlDataset.findIndex(function (d) { return d && d.id === record.id; });
      if (existingIdx >= 0) {
        st.mlDataset[existingIdx] = record;
      } else {
        st.mlDataset.push(record);
      }

      persistDatasetSafe();
      renderMlSidebar();
      renderMlWorkspaceModal();
      (0, __eqDeps.showToast)(
        nextLabel === 1
          ? '✅ Vela salva como GAIN (1) no Dataset ML!'
          : '🚫 Vela salva como TRAP (0) no Dataset ML!',
        'ok'
      );
    }

    function deleteSampleById(sampleId) {
      var st = __eqDeps.STATE;
      if (!Array.isArray(st.mlDataset) || !sampleId) return;
      st.mlDataset = st.mlDataset.filter(function (d) { return d && d.id !== sampleId; });
      persistDatasetSafe();
      renderMlSidebar();
      renderMlWorkspaceModal();
    }

    function computeDatasetSummary() {
      var ds = Array.isArray(__eqDeps.STATE.mlDataset) ? __eqDeps.STATE.mlDataset : [];
      var total = ds.length;
      var wins = 0;
      var mfeSum = 0;
      var symbolsSet = new Set();

      for (var i = 0; i < total; i++) {
        var row = ds[i];
        if (!row) continue;
        if (Number(row.label) === 1) wins++;
        mfeSum += Number(row.mfePct) || 0;
        if (row.symbol) symbolsSet.add(row.symbol);
      }

      var traps = Math.max(0, total - wins);
      var winRatePct = total > 0 ? Math.round((wins / total) * 100) : 0;
      var avgMfePct = total > 0 ? Number((mfeSum / total).toFixed(2)) : 0;

      return {
        total: total,
        wins: wins,
        traps: traps,
        winRatePct: winRatePct,
        avgMfePct: avgMfePct,
        coinsCount: symbolsSet.size
      };
    }

    /* =======================================================================
     * 2. ABA LATERAL DO SUPERGRÁFICO (#side-panel-ml)
     * ======================================================================= */
    function renderMlSidebar() {
      var box = document.getElementById('side-panel-ml');
      if (!box) return;

      var st = __eqDeps.STATE;
      var esc = __eqDeps.escapeHtml;
      var sum = computeDatasetSummary();
      var snap = st.mlSelectedSnapshot;
      var model = st.mlModel;

      var localProb = (snap && Array.isArray(snap.vec)) ? (0, __eqDeps.scoreSampleWithMlModel)(snap.vec) : null;
      var pack16 = snap ? resolveCanonical16ForTime(snap.time) : null;
      var realPred = pack16 ? pack16.realPred : null;
      var vec16 = pack16 && Array.isArray(pack16.vec16) ? pack16.vec16 : (snap && Array.isArray(snap.vec16) ? snap.vec16 : null);

      var snapHtml = '';
      if (snap) {
        var probVal = realPred ? realPred.winProbPct : localProb;
        var probBadge = probVal !== null
          ? '<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ' + (probVal >= 65 ? 'badge-great' : (probVal <= 42 ? 'badge-bad' : 'badge-neutral')) + '">ML ' + probVal + '%</span>'
          : '<span class="px-2 py-0.5 rounded-lg text-[10px] badge-neutral">' + (snap.label ? 'GAIN (1)' : 'TRAP (0)') + '</span>';

        var vec16GridHtml = '';
        if (vec16 && vec16.length === 16) {
          vec16GridHtml =
            '<details class="pt-1.5 border-t border-terminal-800">' +
              '<summary class="cursor-pointer text-[10px] font-bold text-[#d4d4d8] flex items-center justify-between">' +
                '<span>🧬 Vetor Canônico vec16 (16D)</span><span class="text-[#8a8a95]">▾</span>' +
              '</summary>' +
              '<div class="grid grid-cols-2 gap-1 pt-1.5 text-[9.5px]">' +
                VEC16_CANONICAL_NAMES.map(function (nm, idx) {
                  var v = Number(vec16[idx]) || 0;
                  var tone = (0, __eqDeps.signedToneText)(v, 0.55, 0.12, -0.12, -0.50);
                  return '<div class="bg-terminal-900 border border-terminal-800 rounded px-1.5 py-0.5 flex items-center justify-between gap-1">' +
                    '<span class="text-[#8a8a95] truncate">' + esc(nm.slice(5)) + '</span>' +
                    '<strong class="' + tone + '">' + (v >= 0 ? '+' : '') + v.toFixed(2) + '</strong>' +
                  '</div>';
                }).join('') +
              '</div>' +
            '</details>';
        }

        snapHtml =
          '<div class="bg-terminal-950 border border-terminal-700 rounded-2xl p-3 space-y-2">' +
            '<div class="flex items-center justify-between gap-2 border-b border-terminal-800 pb-1.5">' +
              '<div>' +
                '<strong class="text-white text-xs">' + esc(snap.symbol) + ' · ' + esc(String(snap.tf || '').toUpperCase()) + '</strong>' +
                '<div class="text-[10px] text-[#8a8a95]">' + esc(fmtDateShort(snap.time)) + ' · $' + (0, __eqDeps.fmtPrice)(snap.price) + '</div>' +
              '</div>' +
              probBadge +
            '</div>' +

            '<div class="grid grid-cols-3 gap-1.5 text-center bg-terminal-900 border border-terminal-800 rounded-xl p-2 text-[10px]">' +
              '<div><span class="text-[9px] text-[#8a8a95] block">MFE (' + st.mlHorizonBars + 'v)</span><strong class="' + (0, __eqDeps.signedToneText)(snap.mfePct, 6, 1.5, 0, -1) + '">+' + snap.mfePct + '% (' + snap.mfeR + 'R)</strong></div>' +
              '<div><span class="text-[9px] text-[#8a8a95] block">Calor MAE</span><strong class="' + (snap.maeR <= 0.8 ? 'sem-good' : (snap.maeR >= 1.2 ? 'sem-bad' : 'sem-warn')) + '">-' + snap.maeR + 'R</strong></div>' +
              '<div><span class="text-[9px] text-[#8a8a95] block">Range / RSI</span><strong class="text-white">R' + (snap.rangeLvl || 0) + ' · ' + snap.rsi + '</strong></div>' +
            '</div>' +

            '<div class="flex items-center justify-between text-[10px] text-[#a1a1aa]">' +
              '<span>TPS: <strong class="text-white">' + snap.tpsJump + 'x</strong></span>' +
              '<span>CVD: <strong class="' + (0, __eqDeps.signedToneText)(snap.cvdPct, 3, 0.5, -0.5, -3) + '">' + (0, __eqDeps.fmtSigned)(snap.cvdPct, 1, '%') + '</strong></span>' +
              '<span>EXP_BTC: <strong class="' + (0, __eqDeps.signedToneText)(snap.expBtc, 3, 0.3, -0.3, -3) + '">' + (0, __eqDeps.fmtSigned)(snap.expBtc, 1) + '</strong></span>' +
            '</div>' +

            (realPred
              ? '<div class="text-[10px] bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-[#d4d4d8]">' +
                  '🧠 Cérebro 16D (' + realPred.sampleCount + ' casos): Gain <strong class="' + (realPred.winProbPct >= 65 ? 'sem-great' : (realPred.winProbPct <= 42 ? 'sem-bad' : 'text-white')) + '">' + realPred.winProbPct + '%</strong> · Mega <strong class="sem-good">' + realPred.megaProbPct + '%</strong>' +
                '</div>'
              : '') +

            vec16GridHtml +

            '<div class="grid grid-cols-2 gap-1.5 pt-1 text-[10.5px]">' +
              '<button type="button" id="btn-ml-save-win" class="py-1.5 px-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">✅ Salvar Gain</button>' +
              '<button type="button" id="btn-ml-save-trap" class="py-1.5 px-2 rounded-xl badge-bad font-bold">🚫 Salvar Trap</button>' +
            '</div>' +
          '</div>';
      } else {
        snapHtml =
          '<div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 text-[10.5px] text-[#8a8a95] leading-relaxed">' +
            'Ative <strong class="text-white">🎯 Toque na Vela</strong> abaixo (ou mantenha esta aba aberta) e clique em qualquer candle do gráfico para auditar MFE/MAE, confluências e vetor <code class="text-white">vec16</code>.' +
          '</div>';
      }

      var recentRows = (st.mlDataset || []).slice(-6).reverse();

      box.innerHTML =
        '<div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-2.5">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<strong class="text-xs text-white font-extrabold">🧬 Inspetor ML por Vela</strong>' +
            '<button type="button" id="btn-ml-open-ws" class="px-2.5 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[10px] text-white font-bold">⤢ Workspace</button>' +
          '</div>' +

          '<div class="flex items-center justify-between gap-2">' +
            '<button type="button" id="btn-ml-toggle-click" class="flex-1 py-1.5 px-2.5 rounded-xl border text-[10.5px] font-extrabold transition ' +
              (st.mlClickMode ? 'bg-white text-[#050506] border-white' : 'bg-terminal-850 text-[#d4d4d8] border-terminal-700') + '">' +
              (st.mlClickMode ? '🎯 Toque na Vela: ON' : '🎯 Toque na Vela: OFF') +
            '</button>' +
            '<button type="button" id="btn-ml-side-mine" class="py-1.5 px-2.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold text-[10.5px]">⚡ Minerar</button>' +
          '</div>' +

          '<div class="grid grid-cols-2 gap-1.5 text-[10px]">' +
            '<div>' +
              '<label class="block text-[#8a8a95] mb-0.5">Horizonte (Velas)</label>' +
              '<input id="inp-ml-horizon" type="number" min="6" max="120" value="' + Number(st.mlHorizonBars || 24) + '" class="w-full bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-[16px] sm:text-[11px] text-white font-bold outline-none" />' +
            '</div>' +
            '<div>' +
              '<label class="block text-[#8a8a95] mb-0.5">Alvo Gain (R)</label>' +
              '<input id="inp-ml-target-r" type="number" step="0.25" min="1" max="10" value="' + Number(st.mlTargetR || 2.5) + '" class="w-full bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-[16px] sm:text-[11px] text-white font-bold outline-none" />' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-3 gap-1.5 text-center bg-terminal-900 border border-terminal-800 rounded-xl p-2 text-[10px]">' +
            '<div><span class="text-[9px] text-[#8a8a95] block">Amostras</span><strong class="text-white">' + sum.total + '</strong></div>' +
            '<div><span class="text-[9px] text-[#8a8a95] block">Gains / Traps</span><strong class="sem-good">' + sum.wins + '</strong> / <strong class="sem-bad">' + sum.traps + '</strong></div>' +
            '<div><span class="text-[9px] text-[#8a8a95] block">Acc Modelo</span><strong class="' + (model ? (0, __eqDeps.winRateToneText)(model.accuracy) : 'sem-neutral') + '">' + (model ? (model.accuracy + '%') : '--') + '</strong></div>' +
          '</div>' +

          '<button type="button" id="btn-ml-side-train" class="w-full py-2 rounded-xl bg-[#00ff88] hover:opacity-95 text-[#050506] font-extrabold text-[11px]">' +
            '🧠 Treinar Modelo Logístico (' + sum.total + ' velas)' +
          '</button>' +
        '</div>' +

        snapHtml +

        (recentRows.length
          ? '<div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1.5">' +
              '<div class="flex items-center justify-between text-[10px]">' +
                '<span class="text-[#8a8a95] font-bold uppercase">Últimas Velas Mineradas</span>' +
                '<button type="button" id="btn-ml-side-csv" class="text-white hover:underline font-bold">⬇️ .CSV</button>' +
              '</div>' +
              recentRows.map(function (r) {
                var isWin = Number(r.label) === 1;
                return '<div class="flex items-center justify-between bg-terminal-900 border border-terminal-800 rounded-xl px-2.5 py-1.5 text-[10px]">' +
                  '<div class="min-w-0 pr-2">' +
                    '<strong class="text-white">' + esc(r.symbol) + '</strong> <span class="text-[#8a8a95]">' + esc(String(r.tf || '').toUpperCase()) + ' · ' + esc(fmtDateShort(r.time)) + '</span>' +
                    '<div class="text-[9.5px] text-[#8a8a95]">MFE +' + r.mfePct + '% (' + r.mfeR + 'R) · MAE -' + r.maeR + 'R</div>' +
                  '</div>' +
                  '<div class="flex items-center gap-1.5 shrink-0">' +
                    '<span class="px-1.5 py-0.5 rounded font-bold text-[9.5px] ' + (isWin ? 'badge-good' : 'badge-bad') + '">' + (isWin ? 'GAIN' : 'TRAP') + '</span>' +
                    '<button type="button" data-ml-del="' + esc(r.id) + '" class="text-[#8a8a95] hover:text-[#ff1e42] px-1">✕</button>' +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>'
          : '');

      // Bindings da Sidebar ML
      document.getElementById('btn-ml-open-ws')?.addEventListener('click', function () {
        renderMlWorkspaceModal();
        document.getElementById('ml-workspace-modal')?.classList.remove('hidden');
      });

      document.getElementById('btn-ml-toggle-click')?.addEventListener('click', function () {
        st.mlClickMode = !st.mlClickMode;
        renderMlSidebar();
      });

      document.getElementById('btn-ml-side-mine')?.addEventListener('click', function () {
        (0, __eqDeps.autoMineCurrentChartToMl)();
      });

      document.getElementById('btn-ml-side-train')?.addEventListener('click', function () {
        (0, __eqDeps.trainLogisticMlModel)();
      });

      document.getElementById('btn-ml-side-csv')?.addEventListener('click', function () {
        exportMlDataset('csv');
      });

      document.getElementById('inp-ml-horizon')?.addEventListener('change', function (ev) {
        var v = Math.max(6, Math.min(120, Number(ev.target.value) || 24));
        st.mlHorizonBars = v;
        if (st.mlSelectedTime) (0, __eqDeps.inspectCandleForMl)(st.mlSelectedTime);
      });

      document.getElementById('inp-ml-target-r')?.addEventListener('change', function (ev) {
        var v = Math.max(1, Math.min(10, Number(ev.target.value) || 2.5));
        st.mlTargetR = v;
        if (st.mlSelectedTime) (0, __eqDeps.inspectCandleForMl)(st.mlSelectedTime);
      });

      document.getElementById('btn-ml-save-win')?.addEventListener('click', function () {
        upsertSelectedSnapshot(1);
      });

      document.getElementById('btn-ml-save-trap')?.addEventListener('click', function () {
        upsertSelectedSnapshot(0);
      });

      box.querySelectorAll('[data-ml-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          deleteSampleById(btn.getAttribute('data-ml-del'));
        });
      });
    }

    /* =======================================================================
     * 3. WORKSPACE EXPANDIDO (#ml-workspace-modal) — DESKTOP & IPHONE
     * ======================================================================= */
    function renderMlWorkspaceModal() {
      var body = document.getElementById('ml-ws-body');
      if (!body) return;

      var st = __eqDeps.STATE;
      var esc = __eqDeps.escapeHtml;
      var sum = computeDatasetSummary();
      var model = st.mlModel;
      var rows = (st.mlDataset || []).slice().reverse();

      var weightsHtml = '';
      if (model && Array.isArray(model.weights)) {
        weightsHtml =
          '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3.5 space-y-2">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
              '<strong class="text-white text-xs">🧠 Pesos Aprendidos (Regressão Logística Local)</strong>' +
              '<span class="text-[10.5px] text-[#8a8a95]">Bias: <strong class="text-white">' + model.bias + '</strong> · Amostras: <strong class="text-white">' + model.samples + '</strong> · Acurácia: <strong class="sem-great">' + model.accuracy + '%</strong></span>' +
            '</div>' +
            '<div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 text-[10.5px] tabular-nums">' +
              model.weights.map(function (w, idx) {
                var val = Number(w) || 0;
                var tone = (0, __eqDeps.signedToneText)(val, 0.45, 0.08, -0.08, -0.45);
                return '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-2">' +
                  '<span class="text-[9.5px] text-[#8a8a95] block truncate">' + esc(VEC8_LABELS[idx] || ('F' + idx)) + '</span>' +
                  '<strong class="text-xs ' + tone + '">' + (val >= 0 ? '+' : '') + val.toFixed(3) + '</strong>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
      }

      body.innerHTML =
        '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">' +
          '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3">' +
            '<span class="text-[10px] text-[#8a8a95] uppercase block">Total no Dataset</span>' +
            '<strong class="text-lg font-extrabold text-white">' + sum.total + ' velas</strong>' +
            '<span class="text-[10px] text-[#71717a] block">' + sum.coinsCount + ' ativo(s) mapeado(s)</span>' +
          '</div>' +
          '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3">' +
            '<span class="text-[10px] text-[#8a8a95] uppercase block">Taxa Base de Gain</span>' +
            '<strong class="text-lg font-extrabold ' + (0, __eqDeps.winRateToneText)(sum.winRatePct) + '">' + sum.winRatePct + '%</strong>' +
            '<span class="text-[10px] text-[#71717a] block">' + sum.wins + ' Gains / ' + sum.traps + ' Traps</span>' +
          '</div>' +
          '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3">' +
            '<span class="text-[10px] text-[#8a8a95] uppercase block">Onda Média (MFE)</span>' +
            '<strong class="text-lg font-extrabold sem-good">+' + sum.avgMfePct + '%</strong>' +
            '<span class="text-[10px] text-[#71717a] block">Horizonte ' + st.mlHorizonBars + 'v · Alvo ' + st.mlTargetR + 'R</span>' +
          '</div>' +
          '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3 flex flex-col justify-between">' +
            '<span class="text-[10px] text-[#8a8a95] uppercase block">Manutenção</span>' +
            '<button type="button" id="btn-ws-clear-ds" class="mt-1 py-1.5 px-3 rounded-xl badge-bad font-bold text-[11px]">🗑️ Limpar Dataset Local</button>' +
          '</div>' +
        '</div>' +

        weightsHtml +

        /* Cards verticais para Mobile (< lg — zero rolagem horizontal no iPhone) */
        '<div class="lg:hidden space-y-2 tabular-nums">' +
          (rows.length
            ? rows.slice(0, 80).map(function (r) {
                var isWin = Number(r.label) === 1;
                var prob = Array.isArray(r.vec) ? (0, __eqDeps.scoreSampleWithMlModel)(r.vec) : null;
                return '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3 space-y-1.5">' +
                  '<div class="flex items-center justify-between gap-2">' +
                    '<div><strong class="text-white">' + esc(r.symbol) + '</strong> <span class="text-[#8a8a95] text-[11px]">' + esc(String(r.tf || '').toUpperCase()) + ' · ' + esc(fmtDateShort(r.time)) + '</span></div>' +
                    '<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ' + (isWin ? 'badge-great' : 'badge-bad') + '">' + (isWin ? 'GAIN (1)' : 'TRAP (0)') + '</span>' +
                  '</div>' +
                  '<div class="grid grid-cols-3 gap-1.5 bg-terminal-950 border border-terminal-800 rounded-xl p-2 text-[10.5px]">' +
                    '<div><span class="text-[#71717a] block text-[9px]">Preço</span>$' + (0, __eqDeps.fmtPrice)(r.price) + '</div>' +
                    '<div><span class="text-[#71717a] block text-[9px]">MFE / MAE</span><strong class="sem-good">+' + r.mfePct + '%</strong> / <span class="sem-bad">-' + r.maeR + 'R</span></div>' +
                    '<div><span class="text-[#71717a] block text-[9px]">TPS / Prob</span>' + r.tpsJump + 'x · ' + (prob !== null ? (prob + '%') : '--') + '</div>' +
                  '</div>' +
                '</div>';
              }).join('')
            : '<div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-6 text-center text-[#8a8a95]">Dataset vazio. Toque em <strong class="text-white">⚡ Auto-Minerar</strong> no topo!</div>') +
        '</div>' +

        /* Tabela completa de terminal para Desktop (>= lg) */
        '<div class="hidden lg:block bg-terminal-900 border border-terminal-800 rounded-2xl overflow-hidden tabular-nums">' +
          (rows.length
            ? '<table class="w-full text-left border-collapse text-xs">' +
                '<thead>' +
                  '<tr class="bg-terminal-950 border-b border-terminal-800 text-[10px] uppercase text-[#8a8a95]">' +
                    '<th class="py-2.5 px-3">Ativo / TF</th>' +
                    '<th class="py-2.5 px-2.5">Data Vela</th>' +
                    '<th class="py-2.5 px-2.5">Preço</th>' +
                    '<th class="py-2.5 px-2.5">Range / RSI</th>' +
                    '<th class="py-2.5 px-2.5">TPS / CVD / BTC</th>' +
                    '<th class="py-2.5 px-2.5">MFE / MAE</th>' +
                    '<th class="py-2.5 px-2.5">Score ML</th>' +
                    '<th class="py-2.5 px-3 text-right">Rótulo</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody class="divide-y divide-terminal-800/70">' +
                  rows.slice(0, 150).map(function (r) {
                    var isWin = Number(r.label) === 1;
                    var prob = Array.isArray(r.vec) ? (0, __eqDeps.scoreSampleWithMlModel)(r.vec) : null;
                    return '<tr class="hover:bg-terminal-850/60">' +
                      '<td class="py-2 px-3"><strong class="text-white">' + esc(r.symbol) + '</strong> <span class="text-[#8a8a95]">' + esc(String(r.tf || '').toUpperCase()) + '</span></td>' +
                      '<td class="py-2 px-2.5 text-[#a1a1aa]">' + esc(fmtDateShort(r.time)) + '</td>' +
                      '<td class="py-2 px-2.5 text-white">$' + (0, __eqDeps.fmtPrice)(r.price) + '</td>' +
                      '<td class="py-2 px-2.5">R' + (r.rangeLvl || 0) + ' · RSI ' + r.rsi + '</td>' +
                      '<td class="py-2 px-2.5">' + r.tpsJump + 'x · ' + (0, __eqDeps.fmtSigned)(r.cvdPct, 1, '%') + ' · ' + (0, __eqDeps.fmtSigned)(r.expBtc, 1) + '</td>' +
                      '<td class="py-2 px-2.5"><strong class="sem-good">+' + r.mfePct + '% (' + r.mfeR + 'R)</strong> / <span class="sem-bad">-' + r.maeR + 'R</span></td>' +
                      '<td class="py-2 px-2.5 font-bold ' + (prob !== null ? (0, __eqDeps.scoreToneText)(prob) : 'sem-neutral') + '">' + (prob !== null ? (prob + '%') : '--') + '</td>' +
                      '<td class="py-2 px-3 text-right">' +
                        '<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ' + (isWin ? 'badge-great' : 'badge-bad') + '">' + (isWin ? 'GAIN (1)' : 'TRAP (0)') + '</span> ' +
                        '<button type="button" data-ws-del="' + esc(r.id) + '" class="ml-1.5 text-[#8a8a95] hover:text-[#ff1e42]">✕</button>' +
                      '</td>' +
                    '</tr>';
                  }).join('') +
                '</tbody>' +
              '</table>'
            : '<div class="p-8 text-center text-[#8a8a95]">Nenhuma amostra coletada ainda. Toque em <strong class="text-white">⚡ Auto-Minerar</strong> acima para extrair padrões causais do gráfico aberto!</div>') +
        '</div>';

      document.getElementById('btn-ws-clear-ds')?.addEventListener('click', function () {
        st.mlDataset = [];
        persistDatasetSafe();
        renderMlSidebar();
        renderMlWorkspaceModal();
        (0, __eqDeps.showToast)('🗑️ Dataset ML local limpo.', 'info');
      });

      body.querySelectorAll('[data-ws-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          deleteSampleById(btn.getAttribute('data-ws-del'));
        });
      });
    }

    /* =======================================================================
     * 4. EXPORTAÇÃO .CSV E .JSON DO DATASET ML (SAFARI iOS & DESKTOP)
     * ======================================================================= */
    function exportMlDataset(format) {
      var ds = Array.isArray(__eqDeps.STATE.mlDataset) ? __eqDeps.STATE.mlDataset : [];
      if (!ds.length) {
        (0, __eqDeps.showToast)('Dataset vazio — minere ou selecione velas antes de exportar.', 'err');
        return;
      }

      var fmt = String(format || 'csv').toLowerCase();
      var sym = __eqDeps.STATE.symbol || 'CRYPTO';
      var dateTag = new Date().toISOString().slice(0, 10);
      var blob = null;
      var filename = '';

      if (fmt === 'json') {
        var jsonPayload = {
          schema: 'encryptos.chart.ml_dataset.v5',
          exportedAt: new Date().toISOString(),
          count: ds.length,
          model: __eqDeps.STATE.mlModel || null,
          samples: ds
        };
        blob = new Blob([JSON.stringify(jsonPayload, null, 2)], { type: 'application/json;charset=utf-8;' });
        filename = 'encryptos_ml_dataset_' + sym + '_' + dateTag + '.json';
      } else {
        var headers = [
          'id', 'symbol', 'tf', 'time', 'iso_date', 'price',
          'range_lvl', 'rsi', 'tps_jump', 'cvd_pct', 'exp_btc',
          'mfe_pct', 'mfe_r', 'mae_r', 'label_win', 'vec8', 'vec16'
        ];
        var lines = [headers.join(',')];
        for (var i = 0; i < ds.length; i++) {
          var r = ds[i];
          if (!r) continue;
          var iso = Number.isFinite(Number(r.time)) ? new Date(Number(r.time) * 1000).toISOString() : '';
          var v8 = Array.isArray(r.vec) ? '"' + r.vec.join(';') + '"' : '""';
          var v16 = Array.isArray(r.vec16) ? '"' + r.vec16.join(';') + '"' : '""';
          lines.push([
            r.id || '',
            r.symbol || '',
            r.tf || '',
            r.time || 0,
            iso,
            r.price || 0,
            r.rangeLvl || 0,
            r.rsi || 50,
            r.tpsJump || 1,
            r.cvdPct || 0,
            r.expBtc || 0,
            r.mfePct || 0,
            r.mfeR || 0,
            r.maeR || 0,
            Number(r.label) === 1 ? 1 : 0,
            v8,
            v16
          ].join(','));
        }
        blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        filename = 'encryptos_ml_dataset_' + sym + '_' + dateTag + '.csv';
      }

      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      (0, __eqDeps.showToast)('⬇️ Arquivo ' + filename + ' exportado (' + ds.length + ' velas)!', 'ok');
    }

    return {
      renderMlSidebar: renderMlSidebar,
      renderMlWorkspaceModal: renderMlWorkspaceModal,
      exportMlDataset: exportMlDataset
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

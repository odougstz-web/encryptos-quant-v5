/**
 * ENCRYPTOS QUANT v5 — AUDITORIA DE TRADES, REFINADOR DNA WALK-FORWARD & PONTE 4D / CSV
 * Arquivo Oficial: js/ui/backtest-audit.js (v5.0.1)
 * Contrato Global: window.EncryptosParts.backtestAudit(__backtestDeps)
 * Padrão IIFE Zero-Build • 100% Safari iOS Safe (Zero alert/confirm) • Stealth Carbono + Semântica 5 Níveis
 *
 * Responsabilidades:
 *  1. Destravar o boot de js/ui/backtest-app.js expondo:
 *     { openTradeAuditModal, renderModalTradesList, runDnaRefinementForActiveModalCoin,
 *       sendOrderToPaperBotBridge, exportUnifiedRankingCsv, exportAllBatchTradesCsv };
 *  2. Exibir no modal (#trades-modal) a auditoria completa trade a trade descontando 0,15% roundtrip,
 *     separando Treino (70% IS) de Teste Cego (30% OOS), MFE, motivo de saída na Escada e ROE alavancado;
 *  3. Executar o Refinador DNA (ATOMIC_GATES) respeitando a configuração ativa de Alavancagem, Stop e 0x0 (BE);
 *  4. Calcular o lote determinístico Q = (C * R%) / (|E - S| + E * 0,15%) para a ponte eq5_pending_4d_order
 *     e exportar rankings e históricos completos em .CSV compatíveis com Excel/Numbers no iOS e Desktop.
 */
(function (root) {
  'use strict';

  root.EncryptosParts = root.EncryptosParts || {};

  root.EncryptosParts.backtestAudit = function (__eqDeps) {
    /* =======================================================================
     * 1. UTILITÁRIOS SEGUROS DE ESCAPE, CONFIGURAÇÃO ATIVA & DOWNLOAD .CSV
     * ======================================================================= */
    function escHtml(val) {
      return String(val === null || val === undefined ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getActiveSimConfig() {
      var st = __eqDeps.STATE || {};
      return {
        leverage: Math.max(1, Number(st.leverage) || 10),
        stopMode: String(st.stopMode || 'MARGIN_100'),
        stopFixedPct: Number(st.stopFixedPct) || 5,
        beTriggerPct: Number(st.beTriggerPct !== undefined ? st.beTriggerPct : 5),
        totalCostPct: 0.15
      };
    }

    function fmtDateBr(sec) {
      var n = Number(sec);
      if (!Number.isFinite(n) || n <= 0) return '--';
      try {
        return new Date(n * 1000).toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        });
      } catch (_) {
        return '--';
      }
    }

    function downloadCsvFile(filename, content) {
      try {
        var blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1500);
      } catch (_) {
        (0, __eqDeps.showToast)('Não foi possível gerar o download do arquivo .CSV neste navegador.', 'err');
      }
    }

    function updateModalHeaderStats(item) {
      if (!item || !item.best || !item.best.stats) return;
      var st = item.best.stats;
      var lev = Math.max(1, Number(st.leverage || __eqDeps.STATE.leverage) || 1);
      var titleEl = document.getElementById('modal-sym-title');
      var subEl = document.getElementById('modal-sym-sub');

      if (titleEl) {
        titleEl.textContent = item.symbol + ' (' + String(item.tf || '15m').toUpperCase() + ' • ' + lev + 'x) — ' + (item.best.strategy.name || 'Estratégia');
      }
      if (subEl) {
        var netStr = (st.netReturnPct >= 0 ? '+' : '') + st.netReturnPct + '%';
        var oosStr = (st.oosNetPct >= 0 ? '+' : '') + st.oosNetPct + '%';
        subEl.textContent =
          'Pós-0,15% custos • Líq: ' + netStr +
          ' • OOS 30%: ' + oosStr +
          ' • Win: ' + st.winRate + '% (' + st.wins + 'W/' + st.losses + 'L/' + (st.scratches || 0) + 'BE)' +
          ' • PF: ' + st.profitFactor;
      }
    }

    /* =======================================================================
     * 2. ABERTURA DO MODAL DE AUDITORIA & RENDERIZAÇÃO DA LISTA DE TRADES
     * ======================================================================= */
    function openTradeAuditModal(sym, autoRunDna) {
      var cleanSym = (0, __eqDeps.normSym)(sym);
      var item = (__eqDeps.STATE.results || []).find(function (r) {
        return r && r.symbol === cleanSym;
      });
      if (!item) {
        (0, __eqDeps.showToast)('Ativo ainda não processado no lote atual.', 'info');
        return;
      }

      __eqDeps.STATE.activeAuditSym = cleanSym;
      __eqDeps.STATE.lastDnaCandidate = null;

      var dnaBox = document.getElementById('modal-dna-box');
      if (dnaBox) {
        dnaBox.classList.add('hidden');
        dnaBox.innerHTML = '';
      }

      updateModalHeaderStats(item);

      var sc = item.scanner || {};
      var lv = item.liveStatus || {};
      var pillarsCount = Number.isFinite(lv.sixPillarsCount) ? (lv.sixPillarsCount + '/6P · ') : '';
      var snapEl = document.getElementById('modal-scanner-snap');

      if (snapEl) {
        var oiTone = (0, __eqDeps.signedToneText)(sc.effOiTrend, 2.5, 0.25, -0.25, -2.0);
        var btcTone = (0, __eqDeps.signedToneText)(sc.expBtc5m, 4.0, 0.30, -0.30, -3.0);
        var scoreCls = (0, __eqDeps.scoreToneBadge)(sc.ignitionLong || 0);

        snapEl.innerHTML =
          '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + scoreCls + '">Scan ' + (sc.ignitionLong || 0) + '</span> ' +
          '<span class="text-[#a1a1aa]">' + escHtml(pillarsCount) + 'TPS:</span> <strong class="text-white">' + (sc.tps1m || 0) + '/s (' + (sc.tpsRatio || 1) + 'x)</strong> · ' +
          '<span class="text-[#a1a1aa]">OI:</span> <strong class="' + oiTone + '">' + (0, __eqDeps.fmtSigned)(sc.effOiTrend, 2) + '</strong> · ' +
          '<span class="text-[#a1a1aa]">LSR:</span> <strong class="text-white">' + (sc.lsrCurr !== null && sc.lsrCurr !== undefined ? sc.lsrCurr : '--') + '</strong> · ' +
          '<span class="text-[#a1a1aa]">BTC:</span> <strong class="' + btcTone + '">' + (0, __eqDeps.fmtSigned)(sc.expBtc5m, 1) + '</strong> · ' +
          '<span class="text-[#a1a1aa]">Caixa:</span> <strong class="text-white">R' + (sc.maxRange || 0) + '</strong>';
      }

      renderModalTradesList(item.best.signals || []);
      document.getElementById('trades-modal')?.classList.remove('hidden');

      if (autoRunDna) {
        runDnaRefinementForActiveModalCoin();
      }
    }

    function renderModalTradesList(signals) {
      var listEl = document.getElementById('modal-trades-list');
      if (!listEl) return;

      var sigs = Array.isArray(signals) ? signals.slice().reverse() : [];
      if (!sigs.length) {
        listEl.innerHTML =
          '<div class="bg-terminal-950 border border-terminal-800 rounded-xl p-6 text-center text-[#8a8a95]">' +
            'Nenhuma operação acionada para esta regra na janela histórica selecionada.' +
          '</div>';
        return;
      }

      listEl.innerHTML = sigs.map(function (s, idx) {
        var tradeNum = sigs.length - idx;
        var isOos = s.inOutSample === 'OOS';
        var isLong = s.side !== 'SHORT';
        var resVal = Number(s.resultPct) || 0;

        var outcomeBadge = s.outcome === 'WIN'
          ? 'badge-great'
          : (s.outcome === 'BE' ? 'badge-neutral' : (s.outcome === 'OPEN' ? 'badge-warn' : 'badge-bad'));

        var resTone = s.outcome === 'WIN'
          ? (resVal >= 20 ? 'sem-great' : 'sem-good')
          : (s.outcome === 'BE' ? 'sem-neutral' : 'sem-bad');

        var sampleBadge = isOos
          ? '<span class="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold bg-white text-[#050506]">OOS 30%</span>'
          : '<span class="px-1.5 py-0.5 rounded text-[9.5px] bg-terminal-850 text-[#8a8a95] border border-terminal-800">IS 70%</span>';

        var mfeInfo = Number.isFinite(Number(s.mfePct)) && Number(s.mfePct) > 0
          ? ' · MFE +' + Number(s.mfePct).toFixed(2) + '%'
          : '';

        var reasonInfo = s.exitReason ? (' · ' + escHtml(s.exitReason)) : '';

        return (
          '<div class="bg-terminal-950 border ' + (isOos ? 'border-terminal-700' : 'border-terminal-800') + ' rounded-xl px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">' +
            '<div class="min-w-0 space-y-1">' +
              '<div class="flex flex-wrap items-center gap-1.5">' +
                '<span class="text-[10px] text-[#71717a]">#' + tradeNum + '</span>' +
                '<strong class="' + (isLong ? 'sem-good' : 'sem-bad') + '">' + escHtml(s.side || 'LONG') + '</strong>' +
                sampleBadge +
                '<span class="px-1.5 py-0.5 rounded bg-terminal-900 border border-terminal-800 text-[#d4d4d8] text-[9.5px] font-bold">' + escHtml(s.setupTag || 'IGN') + '</span>' +
                '<span class="text-[10px] text-[#8a8a95]">' + escHtml(fmtDateBr(s.time)) + '</span>' +
              '</div>' +
              '<div class="text-[10px] text-[#8a8a95] leading-relaxed">' +
                'Ent <strong class="text-white">$' + (0, __eqDeps.fmtPrice)(s.entry) + '</strong> · ' +
                'Stop <span class="sem-bad">$' + (0, __eqDeps.fmtPrice)(s.stop) + '</span> · ' +
                '0x0/Liq1 <span class="sem-good">$' + (0, __eqDeps.fmtPrice)(s.liq1) + '</span> · ' +
                'Surf <span class="sem-great">$' + (0, __eqDeps.fmtPrice)(s.target) + '</span>' +
                escHtml(mfeInfo) + reasonInfo +
              '</div>' +
            '</div>' +
            '<div class="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">' +
              '<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ' + outcomeBadge + '">' + escHtml(s.outcome || 'CLOSED') + '</span>' +
              '<strong class="text-xs font-extrabold ' + resTone + '">' + (resVal >= 0 ? '+' : '') + resVal.toFixed(2) + '%</strong>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }

    /* =======================================================================
     * 3. REFINADOR DE DNA WALK-FORWARD (CORTA STOPS COM PROVA OOS >= 0%)
     * ======================================================================= */
    function runDnaRefinementForActiveModalCoin() {
      var sym = __eqDeps.STATE.activeAuditSym;
      var item = (__eqDeps.STATE.results || []).find(function (r) {
        return r && r.symbol === sym;
      });
      var features = __eqDeps.STATE.featuresBySym ? __eqDeps.STATE.featuresBySym[sym] : null;
      var engine = root.EncryptosBacktestEngine;
      var dnaBox = document.getElementById('modal-dna-box');

      if (!item || !dnaBox || !engine || typeof engine.refineStrategyDna !== 'function') {
        (0, __eqDeps.showToast)('Refinador DNA indisponível para este ativo.', 'err');
        return;
      }

      if (!Array.isArray(features) || features.length < 35) {
        (0, __eqDeps.showToast)('Rode o lote novamente para hidratar a matriz de features desta moeda.', 'info');
        return;
      }

      var activeCfg = getActiveSimConfig();
      var res = engine.refineStrategyDna(item.best, features, sym, activeCfg);
      dnaBox.classList.remove('hidden');

      if (!res || !res.ok || !res.refined) {
        dnaBox.innerHTML =
          '<div class="flex items-center justify-between gap-2 text-[#d4d4d8]">' +
            '<span>🧬 ' + escHtml((res && res.reason) || 'A estratégia atual já é a configuração ótima validada no OOS 30%.') + '</span>' +
          '</div>';
        return;
      }

      __eqDeps.STATE.lastDnaCandidate = res.refined;
      var rep = res.report || {};
      var oosAfter = res.refined.stats.oosNetPct;
      var addedGatesTxt = Array.isArray(rep.addedTags) && rep.addedTags.length
        ? rep.addedTags.join(' + ')
        : 'Otimização de Perfil de Surf';

      dnaBox.innerHTML =
        '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-800 pb-2">' +
          '<strong class="text-white text-xs">🧬 DNA Refinado Walk-Forward (' + escHtml(res.refined.strategy.stopLabel || 'Surf') + ')</strong>' +
          '<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ' + (oosAfter > 0 ? 'badge-great' : 'badge-good') + '">OOS 30%: ' + (oosAfter >= 0 ? '+' : '') + oosAfter + '%</span>' +
        '</div>' +

        '<div class="grid grid-cols-2 gap-2 pt-0.5 tabular-nums">' +
          '<div class="bg-terminal-900 border border-terminal-800 rounded-xl p-2.5">' +
            '<span class="text-[9.5px] text-[#8a8a95] uppercase block">Antes</span>' +
            '<strong class="text-white">' + rep.beforeWinRate + '% Win</strong> <span class="text-[#8a8a95]">(' + rep.beforeWins + 'W/' + rep.beforeLosses + 'L)</span>' +
            '<div class="font-bold ' + (0, __eqDeps.signedToneText)(rep.beforeNet, 20, 0.5, -0.5, -15) + '">' + (rep.beforeNet >= 0 ? '+' : '') + rep.beforeNet + '%</div>' +
          '</div>' +
          '<div class="bg-terminal-900 border border-[#00ff88]/40 rounded-xl p-2.5">' +
            '<span class="text-[9.5px] sem-great uppercase font-bold block">Depois (DNA Auditado)</span>' +
            '<strong class="text-white">' + rep.afterWinRate + '% Win</strong> <span class="text-[#8a8a95]">(' + rep.afterWins + 'W/' + rep.afterLosses + 'L)</span>' +
            '<div class="font-extrabold sem-great">' + (rep.afterNet >= 0 ? '+' : '') + rep.afterNet + '%</div>' +
          '</div>' +
        '</div>' +

        '<div class="text-[10.5px] text-[#d4d4d8]">' +
          'Filtros DNA acoplados: <strong class="text-white">' + escHtml(addedGatesTxt) + '</strong>' +
        '</div>' +

        '<div class="flex flex-wrap items-center justify-end gap-2 pt-1">' +
          '<button type="button" id="btn-dna-apply-coin" class="px-3 py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold text-[10.5px]">✅ Aplicar em ' + escHtml(sym) + '</button>' +
          '<button type="button" id="btn-dna-replicate-all" class="px-3.5 py-1.5 rounded-xl bg-[#00ff88] hover:opacity-95 text-[#050506] font-extrabold text-[10.5px]">🌐 Salvar no Cofre &amp; Fixar Mestre</button>' +
        '</div>';

      var applyToCurrentCoin = function (pinAsGlobalMaster) {
        item.best = res.refined;
        var coinCtx = Object.assign({}, (__eqDeps.STATE.ctxBySym && __eqDeps.STATE.ctxBySym[sym]) || { symbol: sym, tf: item.tf }, {
          config: activeCfg
        });
        if (__eqDeps.STATE.ctxBySym) __eqDeps.STATE.ctxBySym[sym] = coinCtx;

        if (typeof engine.evaluateLiveStatus === 'function') {
          item.liveStatus = engine.evaluateLiveStatus(res.refined, features, coinCtx);
        }

        var metaPayload = {
          symbol: sym,
          tf: item.tf,
          stats: res.refined.stats,
          customName: '🧬 ' + sym.replace(/USDT$/, '') + ' DNA (' + item.tf + ') · ' + (res.refined.strategy.stopLabel || 'Surf')
        };

        if (pinAsGlobalMaster && typeof engine.setGlobalPanelStrategy === 'function') {
          engine.setGlobalPanelStrategy(res.refined, metaPayload);
        } else if (typeof engine.saveStrategyToVault === 'function') {
          engine.saveStrategyToVault(res.refined, metaPayload);
        }

        updateModalHeaderStats(item);
        renderModalTradesList(item.best.signals || []);
        (0, __eqDeps.refreshVaultAndMasterUI)();
        (0, __eqDeps.renderBatchKpis)();
        (0, __eqDeps.renderEquityCurveCanvas)();
        (0, __eqDeps.renderResultsViews)();
      };

      document.getElementById('btn-dna-apply-coin')?.addEventListener('click', function () {
        applyToCurrentCoin(false);
        (0, __eqDeps.showToast)('🧬 DNA refinado aplicado em ' + sym + ' e salvo no Cofre!', 'ok');
      });

      document.getElementById('btn-dna-replicate-all')?.addEventListener('click', function () {
        applyToCurrentCoin(true);
        (0, __eqDeps.showToast)('🌐 DNA de ' + sym + ' fixado como Estratégia Mestre em todo o Painel!', 'ok');
      });
    }

    /* =======================================================================
     * 4. PONTE DETERMINÍSTICA P/ PAPER BOT & EXPORTAÇÕES .CSV DO LABORATÓRIO
     * ======================================================================= */
    function sendOrderToPaperBotBridge(sym) {
      var cleanSym = (0, __eqDeps.normSym)(sym);
      var item = (__eqDeps.STATE.results || []).find(function (r) {
        return r && r.symbol === cleanSym;
      });
      var plan = (item && item.liveStatus && (item.liveStatus.livePlan || item.liveStatus.tacticalPlan)) || null;
      if (!plan) {
        (0, __eqDeps.showToast)('Plano tático indisponível para ' + cleanSym + '.', 'err');
        return;
      }

      var engine = root.EncryptosBacktestEngine;
      if (!engine || typeof engine.calculateDeterministicOrder !== 'function') {
        (0, __eqDeps.showToast)('Motor determinístico de lote indisponível.', 'err');
        return;
      }

      var capInput = Number(document.getElementById('inp-capital')?.value);
      var capital = Math.max(50, Number.isFinite(capInput) && capInput > 0 ? capInput : (Number(__eqDeps.STATE.capitalUsd) || 10000));
      var enrichedPlan = Object.assign({}, plan, {
        leverage: plan.leverage || __eqDeps.STATE.leverage || 10,
        stopMode: plan.stopMode || __eqDeps.STATE.stopMode || 'STRUCTURAL',
        beTriggerPct: plan.beTriggerPct !== undefined ? plan.beTriggerPct : (__eqDeps.STATE.beTriggerPct ?? 5)
      });

      var ord = engine.calculateDeterministicOrder(enrichedPlan, cleanSym, item.tf || __eqDeps.STATE.tf, capital);
      if (ord && ord.text) {
        (0, __eqDeps.copyTextSafe)(
          ord.text,
          '🚀 Ordem 4D de ' + cleanSym + ' (Q=' + (ord.qtyFmt || (ord.payload && ord.payload.qty)) + ') copiada e enviada à Ponte do Paper Bot!'
        );
      }
    }

    function exportUnifiedRankingCsv() {
      var results = (0, __eqDeps.getFilteredAndSortedResults)();
      if (!Array.isArray(results) || !results.length) {
        (0, __eqDeps.showToast)('Rode um lote de Backtest primeiro para exportar o ranking em .CSV.', 'info');
        return;
      }

      var headers = [
        'Rank', 'Ativo', 'TF', 'Alavancagem_x', 'Stop_Modo', 'BE_Gatilho_Pct',
        'Preco_Atual', 'Scanner_Score', 'Pilares_6', 'Range_Max', 'TPS_1m', 'TPS_Ratio',
        'OI_Trend', 'LSR', 'EXP_BTC_5m', 'Gatilho_Ao_Vivo', 'Estrategia_Campea',
        'Trades_Total', 'Wins', 'Losses', 'BE_Count', 'WinRate_Pct',
        'Retorno_Liq_Pct', 'OOS_30_Pct', 'Profit_Factor', 'Max_DD_Pct', 'Maior_Onda_Pct'
      ];

      var rows = results.map(function (r, i) {
        var s = (r.best && r.best.stats) || {};
        var sc = r.scanner || {};
        var lv = r.liveStatus || {};
        var stratName = String((r.best && r.best.strategy && r.best.strategy.name) || 'Estrategia').replace(/"/g, '""');

        return [
          i + 1,
          r.symbol,
          r.tf || __eqDeps.STATE.tf,
          s.leverage || __eqDeps.STATE.leverage || 1,
          s.stopMode || __eqDeps.STATE.stopMode || 'STRUCTURAL',
          s.beTriggerPct !== undefined ? s.beTriggerPct : (__eqDeps.STATE.beTriggerPct ?? 0),
          (0, __eqDeps.fmtPrice)(r.lastPrice),
          sc.ignitionLong || 0,
          lv.sixPillarsCount !== undefined ? lv.sixPillarsCount : '',
          sc.maxRange || 0,
          sc.tps1m || 0,
          sc.tpsRatio || 1,
          sc.effOiTrend || 0,
          sc.lsrCurr !== null && sc.lsrCurr !== undefined ? sc.lsrCurr : '',
          sc.expBtc5m || 0,
          lv.directTrigger ? 'SIM' : 'NAO',
          '"' + stratName + '"',
          s.totalExec || 0,
          s.wins || 0,
          s.losses || 0,
          s.scratches || 0,
          s.winRate || 0,
          s.netReturnPct || 0,
          s.oosNetPct || 0,
          s.profitFactor || 0,
          s.maxDrawdownPct || 0,
          s.maxWavePct || 0
        ].join(',');
      });

      var fname = 'encryptos_ranking_backtest_' + (__eqDeps.STATE.tf || '15m') + '_' + (__eqDeps.STATE.leverage || 1) + 'x_' + new Date().toISOString().slice(0, 10) + '.csv';
      downloadCsvFile(fname, [headers.join(',')].concat(rows).join('\n'));
      (0, __eqDeps.showToast)('⬇️ Ranking consolidado (' + rows.length + ' ativos) exportado em .CSV!', 'ok');
    }

    function exportAllBatchTradesCsv() {
      var allResults = __eqDeps.STATE.results || [];
      if (!allResults.length) {
        (0, __eqDeps.showToast)('Rode um lote primeiro para exportar o histórico de trades.', 'info');
        return;
      }

      var headers = [
        'Ativo', 'TF', 'Amostra', 'Data_Entrada_ISO', 'Data_Saida_ISO',
        'Lado', 'Alavancagem_x', 'Setup', 'Motivo_Saida',
        'Entrada', 'Stop', 'Liq1_0x0', 'Liq2_Pool', 'Alvo_Surf',
        'MFE_Spot_Pct', 'Resultado', 'Retorno_Liq_ROE_Pct'
      ];
      var rows = [];

      for (var i = 0; i < allResults.length; i++) {
        var r = allResults[i];
        var sigs = (r && r.best && Array.isArray(r.best.signals)) ? r.best.signals : [];
        for (var j = 0; j < sigs.length; j++) {
          var s = sigs[j];
          rows.push([
            r.symbol,
            r.tf,
            s.inOutSample || 'IS',
            s.time ? new Date(s.time * 1000).toISOString() : '',
            s.exitTime ? new Date(s.exitTime * 1000).toISOString() : '',
            s.side || 'LONG',
            s.leverage || __eqDeps.STATE.leverage || 1,
            '"' + String(s.setupTag || 'IGN').replace(/"/g, '""') + '"',
            s.exitReason || '',
            (0, __eqDeps.fmtPrice)(s.entry),
            (0, __eqDeps.fmtPrice)(s.stop),
            (0, __eqDeps.fmtPrice)(s.liq1),
            (0, __eqDeps.fmtPrice)(s.liq2),
            (0, __eqDeps.fmtPrice)(s.target),
            s.mfePct !== undefined ? s.mfePct : '',
            s.outcome || '',
            s.resultPct || 0
          ].join(','));
        }
      }

      var fname = 'encryptos_batch_trades_' + (__eqDeps.STATE.tf || '15m') + '_' + Date.now() + '.csv';
      downloadCsvFile(fname, [headers.join(',')].concat(rows).join('\n'));
      (0, __eqDeps.showToast)('⬇️ ' + rows.length + ' operações auditadas exportadas em .CSV!', 'ok');
    }

    return {
      openTradeAuditModal: openTradeAuditModal,
      renderModalTradesList: renderModalTradesList,
      runDnaRefinementForActiveModalCoin: runDnaRefinementForActiveModalCoin,
      sendOrderToPaperBotBridge: sendOrderToPaperBotBridge,
      downloadCsvFile: downloadCsvFile,
      exportUnifiedRankingCsv: exportUnifiedRankingCsv,
      exportAllBatchTradesCsv: exportAllBatchTradesCsv
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

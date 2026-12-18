(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.tradePanel = {
    recalcPosition(__eqDeps) {
window.recalcPosition = function () {
      const account = typeof window.getUnifiedPaperAccountSnapshot === 'function' ? window.getUnifiedPaperAccountSnapshot() : null;
      const cap = account && Number(account.equity) > 0
        ? Number(account.equity)
        : (parseFloat(document.getElementById('calcCapital')?.value) || __eqDeps.state.risk.currentEquity);
      const riskPct = (parseFloat(document.getElementById('calcRiskPct')?.value) || 0.5) / 100;
      const maxLev = parseFloat(document.getElementById('calcMaxLev')?.value) || 3.0;
      const feeSlip = (parseFloat(document.getElementById('calcFeeSlipPct')?.value) || 0.15) / 100;
      const entry = parseFloat(document.getElementById('calcEntry')?.value) || 0;
      const stop = parseFloat(document.getElementById('calcStop')?.value) || 0;
      const t1 = parseFloat(document.getElementById('calcTarget1')?.value) || 0;
      const t2 = parseFloat(document.getElementById('calcTarget2')?.value) || 0;

      const warnEl = document.getElementById('calcGuardWarning');
      const side = String(document.getElementById('calcSide')?.value || 'LONG').toUpperCase();
      const guard = (0, __eqDeps.checkRiskGuards)(side);

      if (entry <= 0 || stop <= 0 || entry === stop) {
        document.getElementById('resQty').textContent = '--';
        return null;
      }

      const unitRisk = Math.abs(entry - stop) + entry * feeSlip;
      const rawQty = (cap * riskPct) / unitRisk;
      const maxQty = (cap * maxLev) / entry;
      const qty = Math.min(rawQty, maxQty);
      const qtyFmt = entry >= 100 ? Number(qty.toFixed(3)) : entry >= 1 ? Number(qty.toFixed(2)) : Math.round(qty);
      const notional = qtyFmt * entry;
      const effLev = notional / Math.max(1, cap);
      const maxLoss = qtyFmt * unitRisk;
      const rr1 = t1 > 0 ? Math.max(0, (Math.abs(t1 - entry) - entry * feeSlip) / unitRisk) : 0;
      const rr2 = t2 > 0 ? Math.max(0, (Math.abs(t2 - entry) - entry * feeSlip) / unitRisk) : 0;

      document.getElementById('resQty').textContent = String(qtyFmt);
      document.getElementById('resNotional').textContent = (0, __eqDeps.fmtUsd)(notional);
      document.getElementById('resEffLev').textContent = `${effLev.toFixed(2)}x`;
      document.getElementById('resMaxLoss').textContent = `-$${maxLoss.toFixed(2)}`;
      document.getElementById('resNetRR').textContent = `${rr1.toFixed(2)}R / ${rr2.toFixed(2)}R`;

      if (warnEl) {
        if (!guard.ok) {
          warnEl.textContent = `⛔ VETO DO GUARDIÃO: ${guard.reason}`;
          warnEl.classList.remove('hidden');
        } else if (rr2 < 1.8) {
          warnEl.textContent = `⚠️ R/R líquido final (${rr2.toFixed(2)}R) abaixo do mínimo recomendado (1.80R).`;
          warnEl.classList.remove('hidden');
        } else {
          warnEl.classList.add('hidden');
        }
      }
      return { qty: qtyFmt, entry, stop, t1, t2, feeSlip, notional, maxLoss, rr1, rr2, effLev };
    };
    },

    loadCurrentAssetIntoCalculator(__eqDeps) {
window.loadCurrentAssetIntoCalculator = function () {
      const a = __eqDeps.state.assetMap[__eqDeps.state.selectedSymbol] || __eqDeps.state.validAssets[0];
      if (!a) return;
      (0, __eqDeps.fillCalculator)({ symbol: a.symbol, ...a.surfPlan, viaLabel: `${a.conclusion} (${a.ignitionLong}pts)` });
    };
    },

    sendAssetToRisk(__eqDeps) {
window.sendAssetToRisk = function (execNow) {
      window.loadCurrentAssetIntoCalculator();
      window.switchMainTab('risk');
      if (execNow) window.executePaperTrade();
    };
    },

    copyOrderFromReport(__eqDeps) {
window.copyOrderFromReport = function () {
      window.loadCurrentAssetIntoCalculator();
      window.copyCalculatedOrder();
    };
    },

    copyCalculatedOrder(__eqDeps) {
window.copyCalculatedOrder = function () {
      const calc = window.recalcPosition();
      if (!calc) { (0, __eqDeps.showToast)('Preencha Entrada e Stop válidos.', 'error'); return; }
      const sym = (0, __eqDeps.normSym)(document.getElementById('calcSymbol').value);
      const side = document.getElementById('calcSide').value;
      const txt = [
        `🚀 ORDEM ENCRYPTOS — ${sym} (${side})`,
        `Lote Exato (Q): ${calc.qty} | Nocional: ${(0, __eqDeps.fmtUsd)(calc.notional)}`,
        `Entrada: $${(0, __eqDeps.fmtPrice)(calc.entry)} | Stop: $${(0, __eqDeps.fmtPrice)(calc.stop)}`,
        `🛡️ Liq 1 (25%+BE): $${(0, __eqDeps.fmtPrice)(calc.t1)} | 🌊 Surf Máx: $${(0, __eqDeps.fmtPrice)(calc.t2)}`
      ].join('\n');
      (0, __eqDeps.copyTextSafe)(txt, `📋 Ordem de ${sym} copiada!`);
    };
    },

    executePaperTrade(__eqDeps) {
window.executePaperTrade = async function () {
      const side = String(document.getElementById('calcSide')?.value || 'LONG').toUpperCase();
      const guard = (0, __eqDeps.checkRiskGuards)(side);
      if (!guard.ok) { (0, __eqDeps.showToast)(`⛔ Veto: ${guard.reason}`, 'error'); return; }
      const calc = window.recalcPosition();
      if (!calc || calc.qty <= 0) { (0, __eqDeps.showToast)('Valores de Entrada/Stop inválidos.', 'error'); return; }

      const sym = (0, __eqDeps.normSym)(document.getElementById('calcSymbol').value);
      const via = document.getElementById('calcViaLabel').value || 'Ignição Pura';
      const ledgerApi = root.EncryptosBacktestTelegramPaper;
      const ledger = ledgerApi && typeof ledgerApi.getPaperLedger === 'function' ? ledgerApi.getPaperLedger() : null;
      const configStatus = ledgerApi && typeof ledgerApi.getPaperLedgerConfigStatus === 'function'
        ? ledgerApi.getPaperLedgerConfigStatus() : null;
      if (configStatus?.mismatch) {
        (0, __eqDeps.showToast)('🛑 DIVERGÊNCIA REAL: Terminal e Cloud Worker usam Firebase/path diferentes. Entrada bloqueada.', 'error');
        return null;
      }
      if (!ledger) {
        (0, __eqDeps.showToast)('🛑 Ledger Paper indisponível; abertura bloqueada.', 'error');
        return;
      }

      const account = typeof root.getUnifiedPaperAccountSnapshot === 'function'
        ? (root.getUnifiedPaperAccountSnapshot() || {}) : {};
      const legacyPositions = Array.isArray(account.openPositions) ? account.openPositions
        : (__eqDeps.state.openPositions || []).map((position) => Object.assign({ source: 'PAPER_TERMINAL' }, position));
      let reservation;
      try {
        const canonicalState = await ledger.read();
        if (!(Number(canonicalState.account?.equityUsd) > 0) ||
            !canonicalState.migrations?.browser_v1 ||
            !canonicalState.migrations?.cloud_v1) {
          throw new Error('Conta Paper canônica ainda não foi inicializada ou migrada pelo painel.');
        }
        const config = root.EncryptosEngineControl && typeof root.EncryptosEngineControl.getConfig === 'function'
          ? root.EncryptosEngineControl.getConfig() : {};
        const risk = config.risk || {};
        const manualKey = root.crypto && typeof root.crypto.randomUUID === 'function'
          ? root.crypto.randomUUID()
          : (Date.now() + '_' + Math.random().toString(36).slice(2));
        const reserveResult = await ledger.reserveOpen({
          idempotencyKey: 'PAPER_TERMINAL:MANUAL:' + manualKey,
          symbol: sym,
          side,
          source: 'PAPER_TERMINAL',
          owner: 'browser/js/ui/trade-panel.js',
          marginUsd: calc.notional / Math.max(1, calc.effLev),
          notionalUsd: calc.notional,
          policy: {
            maxOpenPositions: risk.allowUnlimitedPaperEntries ? 0 : (account.maxOpenPositions ?? risk.maxOpenPositions ?? 6),
            maxOpenLong: risk.allowUnlimitedPaperEntries ? 0 : (risk.maxOpenLong ?? 4),
            maxOpenShort: risk.allowUnlimitedPaperEntries ? 0 : (risk.maxOpenShort ?? 3),
            maxTradesPerDay: risk.allowUnlimitedPaperEntries ? 0 : Number(account.maxTradesPerDay ?? risk.maxTradesPerDay) || 3,
            maxDailyDdPct: Number(risk.maxDailyDrawdown) > 0 ? Number(risk.maxDailyDrawdown) * 100 : 1.5,
            maxConsecutiveLosses: Number(risk.maxConsecutiveLosses) || 2,
            pauseMinutes: 60,
            equityUsd: Number(account.equity) || Number(account.localEquityUsd) || Number(__eqDeps.state.risk.currentEquity) || 0
          }
        });
        if (!reserveResult.ok || !reserveResult.reservation?.reservationId) {
          (0, __eqDeps.showToast)('🛑 ' + (reserveResult.reason || 'Reserva Paper recusada.'), 'error');
          return;
        }
        if (reserveResult.status === 'OPEN' || reserveResult.status === 'CLOSING' || reserveResult.status === 'CLOSED') {
          (0, __eqDeps.showToast)('⚠️ Esta ordem já existe no ledger Paper; duplicata bloqueada.', 'warn');
          return;
        }
        reservation = reserveResult.reservation;
      } catch (ledgerError) {
        (0, __eqDeps.showToast)('🛑 Reserva Paper falhou: ' + (ledgerError?.message || ledgerError), 'error');
        return;
      }

      const openedAt = new Date().toISOString();
      const openedSec = Math.floor(Date.now() / 1000);
      const position = {
        id: reservation.positionId,
        source: 'PAPER_TERMINAL',
        paperReservationId: reservation.reservationId,
        symbol: sym,
        tf: String((__eqDeps.state.assetMap[sym] && __eqDeps.state.assetMap[sym].tf) || '—'),
        leverage: calc.effLev,
        side,
        viaLabel: via,
        initialQty: calc.qty,
        remQty: calc.qty,
        entry: calc.entry,
        activeStop: calc.stop,
        initialStop: calc.stop,
        stopAtEntry: calc.stop,
        target1: calc.t1,
        originalTarget1: calc.t1,
        target2: calc.t2,
        initialTarget2: calc.t2,
        hitLiq1: false,
        realizedUsd: 0,
        feeFrac: calc.feeSlip,
        notional: calc.notional,
        notionalInitial: calc.notional,
        marginUsd: calc.notional / Math.max(1, calc.effLev),
        openedAt,
        openedSec,
        maxFavorablePct: 0,
        maxAdversePct: 0,
        partials: [],
        lastPrice: __eqDeps.state.livePrices[sym] || calc.entry
      };

      try {
        const commit = await ledger.commitOpen(reservation.reservationId, position);
        if (!commit.ok) throw new Error(commit.reason || 'Commit Paper recusado.');
      } catch (ledgerError) {
        await ledger.releaseReservation(reservation.reservationId, ledgerError?.message || 'commit_terminal_falhou').catch(() => {});
        (0, __eqDeps.showToast)('🛑 Confirmação Paper falhou: ' + (ledgerError?.message || ledgerError), 'error');
        return;
      }

      __eqDeps.state.openPositions.unshift(position);
      __eqDeps.state.risk.tradesToday += 1;
      (0, __eqDeps.saveRiskState)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      (0, __eqDeps.connectLiveWebSocket)();
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-opened', { detail: { source: 'PAPER_TERMINAL', position } }));
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', { detail: { source: 'PAPER_TERMINAL', symbol: sym, position } }));
      }
      (0, __eqDeps.showToast)(`🚀 Paper Bot abriu ${side} em ${sym} (Q=${calc.qty})!`, 'success');
    };
    },

    closePaperPositionManual(__eqDeps) {
window.closePaperPositionManual = async function (id) {
      const pos = __eqDeps.state.openPositions.find((p) => p.id === id);
      if (!pos) return;
      return await (0, __eqDeps.closePaperPosition)(pos, __eqDeps.state.livePrices[pos.symbol] || pos.lastPrice || pos.entry, 'Manual');
    };
    },

    resetDailyRiskCounters(__eqDeps) {
window.resetDailyRiskCounters = async function () {
      const panelApi = root.EncryptosBacktestTelegramPaper;
      const ledger = panelApi && typeof panelApi.getPaperLedger === 'function' ? panelApi.getPaperLedger() : null;
      if (!ledger || typeof ledger.read !== 'function' || typeof ledger.resetDailyCounters !== 'function') {
        (0, __eqDeps.showToast)('🛑 Ledger canônico indisponível; turno não foi resetado.', 'error');
        return;
      }
      try {
        const before = await ledger.read();
        if (!(Number(before.account?.equityUsd) > 0) ||
            !before.migrations?.browser_v1 || !before.migrations?.cloud_v1) {
          throw new Error('Conta Paper ainda não foi migrada para o livro canônico.');
        }
        await ledger.resetDailyCounters();
        const after = await ledger.read();
        const canonicalEquity = Number(after.account?.equityUsd);
        if (!(canonicalEquity > 0)) throw new Error('Saldo canônico inválido após reset.');
        __eqDeps.state.risk.currentEquity = Number(canonicalEquity.toFixed(2));
        __eqDeps.state.risk.startingEquity = Number(canonicalEquity.toFixed(2));
        __eqDeps.state.risk.tradesToday = 0;
        __eqDeps.state.risk.consecutiveLosses = 0;
        const radar = root.EncryptosPaperTelegram;
        if (radar && typeof radar.resetDailyCounters === 'function') radar.resetDailyCounters();
        (0, __eqDeps.saveRiskState)();
        (0, __eqDeps.renderRiskAndPaperBot)();
        (0, __eqDeps.showToast)('🔄 Turno e limites diários resetados no livro Paper único.', 'info');
      } catch (error) {
        (0, __eqDeps.showToast)('🛑 Reset canônico não confirmado: ' + (error?.message || error), 'error');
      }
    };
    },

    exportJournalCsv(__eqDeps) {
window.exportJournalCsv = function () {
      if (typeof window.exportUnifiedPaperAccountCsv === 'function') { window.exportUnifiedPaperAccountCsv(); return; }
      if (!__eqDeps.state.journal.length) { (0, __eqDeps.showToast)('Diário vazio.', 'info'); return; }
      const hdr = ['ID', 'Fechamento', 'Ativo', 'Lado', 'Tese', 'Entrada', 'Saida', 'Qtd', 'Parcial_Liq1', 'Motivo', 'PnL_Liq_USD'];
      const rows = __eqDeps.state.journal.map((j) => [
        j.id, j.closedAt, j.symbol, j.side, `"${j.viaLabel}"`, j.entry, j.exitPrice, j.qty, j.hitLiq1 ? 'SIM' : 'NAO', j.reason, j.netUsd
      ].join(','));
      const blob = new Blob(['\uFEFF' + [hdr.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `encryptos_paperbot_journal_${Date.now()}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      (0, __eqDeps.showToast)('⬇️ Diário exportado em .CSV!', 'success');
    };
    },

    clearJournalHistory(__eqDeps) {
window.clearJournalHistory = function () {
      __eqDeps.state.journal = [];
      (0, __eqDeps.saveRiskState)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      (0, __eqDeps.showToast)('Histórico do Paper Terminal limpo. O diário do Paper Bot Radar foi preservado.', 'info');
    };
    },

    checkPendingExternalOrder(__eqDeps) {
window.checkPendingExternalOrder = function (manual = false) {
      try {
        const raw = localStorage.getItem(__eqDeps.PENDING_ORDER_KEY);
        if (!raw) { if (manual) (0, __eqDeps.showToast)('Nenhuma ordem pendente do Chart/Backtest.', 'info'); return; }
        const ord = JSON.parse(raw);
        if (!ord || !ord.symbol || (!manual && ord.ts <= __eqDeps.state.lastSeenOrderTs)) return;
        __eqDeps.state.pendingExternalOrder = ord;
        __eqDeps.state.lastSeenOrderTs = ord.ts || Date.now();
        document.getElementById('pendingOrderSummary').textContent =
          `${ord.symbol} (${ord.side} · ${String(ord.tf || '15m').toUpperCase()}) | Entrada: $${(0, __eqDeps.fmtPrice)(ord.entry)} | Stop: $${(0, __eqDeps.fmtPrice)(ord.stop)} | Liq1(BE): $${(0, __eqDeps.fmtPrice)(ord.liq1)} | Surf: $${(0, __eqDeps.fmtPrice)(ord.target)}`;
        document.getElementById('pendingOrderBanner')?.classList.remove('hidden');
      } catch (_) {}
    };
    },

    acceptPendingOrder(__eqDeps) {
window.acceptPendingOrder = function (execNow) {
      const o = __eqDeps.state.pendingExternalOrder;
      if (!o) return;
      (0, __eqDeps.fillCalculator)({ ...o, viaLabel: `Ponte ${String(o.tf || '15m').toUpperCase()} (Chart/Lote)` });
      window.dismissPendingOrder();
      window.switchMainTab('risk');
      if (execNow) window.executePaperTrade();
    };
    },

    dismissPendingOrder(__eqDeps) {
window.dismissPendingOrder = function () {
      document.getElementById('pendingOrderBanner')?.classList.add('hidden');
      __eqDeps.state.pendingExternalOrder = null;
      try { localStorage.removeItem(__eqDeps.PENDING_ORDER_KEY); } catch (_) {}
    };
    },

    clearActiveGlobalStrategy(__eqDeps) {
window.clearActiveGlobalStrategy = function () {
      window.EncryptosBacktestEngine?.clearGlobalPanelStrategy?.();
      (0, __eqDeps.syncGlobalMasterStrategyBanner)();
      (0, __eqDeps.showToast)('🔓 Estratégia Mestre desafixada do Painel.', 'info');
    };
    }
  };
})(window);

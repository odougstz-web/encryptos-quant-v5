(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalRisk = function (__eqDeps) {

function checkRiskGuards() {
      const dd = (__eqDeps.state.risk.currentEquity - __eqDeps.state.risk.startingEquity) / Math.max(1, __eqDeps.state.risk.startingEquity);
      if (dd <= -__eqDeps.state.risk.maxDailyDrawdown) return { ok: false, reason: 'DISJUNTOR DIÁRIO (-1,5%) ATIVADO!' };
      if (__eqDeps.state.risk.tradesToday >= __eqDeps.state.risk.maxTradesPerDay) return { ok: false, reason: 'LIMITE DE 3 TRADES NO TURNO ATINGIDO!' };
      if (__eqDeps.state.risk.consecutiveLosses >= __eqDeps.state.risk.maxConsecutiveLosses) return { ok: false, reason: 'PAUSA OBRIGATÓRIA (2 STOPS SEGUIDOS)!' };
      return { ok: true, reason: 'LIBERADO' };
    }

function fillCalculator(o) {
      document.getElementById('calcSymbol').value = (0, __eqDeps.normSym)(o.symbol);
      document.getElementById('calcSide').value = o.side || 'LONG';
      document.getElementById('calcCapital').value = __eqDeps.state.risk.currentEquity.toFixed(2);
      document.getElementById('calcEntry').value = (0, __eqDeps.fmtPrice)(o.entry);
      document.getElementById('calcStop').value = (0, __eqDeps.fmtPrice)(o.stop);
      document.getElementById('calcTarget1').value = (0, __eqDeps.fmtPrice)(o.liq1 || o.target1);
      document.getElementById('calcTarget2').value = (0, __eqDeps.fmtPrice)(o.target || o.target2);
      if (o.viaLabel) document.getElementById('calcViaLabel').value = o.viaLabel;
      window.recalcPosition();
    }

function firstFinitePaper(values) {
      for (const value of values) {
        if (value === null || value === undefined || value === '') continue;
        const n = Number(value);
        if (Number.isFinite(n)) return n;
      }
      return 0;
    }

    function closePaperPosition(pos, exitPrice, reason) {
      const idx = __eqDeps.state.openPositions.findIndex((p) => p.id === pos.id);
      if (idx === -1) return;
      const entry = Number(pos.entry ?? pos.entryPrice);
      const exit = Number(exitPrice);
      const remQty = firstFinitePaper([pos.remQty, pos.qtyOpen, pos.remainingQty]);
      const initialQty = firstFinitePaper([pos.initialQty, pos.qtyInitial, pos.quantity, remQty]);
      const realizedUsd = firstFinitePaper([pos.realizedUsd, pos.realizedPnlUsd, 0]);
      if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0 ||
          !Number.isFinite(remQty) || remQty < 0 || !Number.isFinite(initialQty) || initialQty <= 0 || initialQty < remQty) {
        (0, __eqDeps.showToast)('⚠️ Posição com preço/quantidade incompletos. Mantida aberta para evitar PnL falso.', 'warn');
        return;
      }
      const dir = String(pos.side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
      const feeFrac = firstFinitePaper([pos.feeFrac, 0.0015]);
      const legPnl = (exit - entry) * dir * remQty;
      const fees = (entry + exit) * initialQty * (feeFrac / 2);
      const netUsd = Number((realizedUsd + legPnl - fees).toFixed(2));

      __eqDeps.state.openPositions.splice(idx, 1);
      __eqDeps.state.risk.currentEquity = Number((__eqDeps.state.risk.currentEquity + netUsd).toFixed(2));
      if (netUsd < 0) __eqDeps.state.risk.consecutiveLosses += 1;
      else __eqDeps.state.risk.consecutiveLosses = 0;

      __eqDeps.state.journal.unshift({
        id: pos.id,
        openedAt: pos.openedAt || pos.ts || null,
        openedSec: Number.isFinite(Number(pos.openedSec)) ? Number(pos.openedSec) : (Number.isFinite(Date.parse(pos.openedAt)) ? Math.floor(Date.parse(pos.openedAt) / 1000) : null),
        closedAt: new Date().toISOString(),
        symbol: pos.symbol,
        side: pos.side,
        viaLabel: pos.viaLabel || pos.strategyName || 'Paper Terminal',
        entry,
        exitPrice: exit,
        qty: initialQty,
        hitLiq1: Boolean(pos.hitLiq1 || pos.partialTaken),
        reason,
        netUsd,
        telegramEntryStatus: 'not_applicable'
      });

      (0, __eqDeps.saveRiskState)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      (0, __eqDeps.showToast)(`🏁 ${pos.symbol} encerrado (${reason}): ${netUsd >= 0 ? '+' : ''}$${netUsd.toFixed(2)}`, netUsd >= 0 ? 'success' : 'warn');
    }

function renderRiskAndPaperBot() {
      const pnlTurno = __eqDeps.state.risk.currentEquity - __eqDeps.state.risk.startingEquity;
      const pnlPct = (pnlTurno / Math.max(1, __eqDeps.state.risk.startingEquity)) * 100;
      const guard = (0, __eqDeps.checkRiskGuards)();

      document.getElementById('navOpenPosCount').textContent = String(__eqDeps.state.openPositions.length);
      document.getElementById('riskEquityDisplay').textContent = `$${__eqDeps.state.risk.currentEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const pnlEl = document.getElementById('riskDailyPnlDisplay');
      pnlEl.textContent = `PnL Turno: ${pnlTurno >= 0 ? '+' : ''}$${pnlTurno.toFixed(2)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`;
      pnlEl.className = `text-[11px] font-semibold ${(0, __eqDeps.signedToneText)(pnlPct, 2.0, 0.05, -0.05, -1.0)}`;
      const ddEl = document.getElementById('riskDrawdownStatus');
      ddEl.textContent = guard.ok ? 'LIBERADO' : guard.reason;
      ddEl.className = `text-xs sm:text-sm font-bold mt-1 ${guard.ok ? 'sem-good' : 'sem-bad'}`;
      document.getElementById('riskTradesCountDisplay').textContent = `${__eqDeps.state.risk.tradesToday} / ${__eqDeps.state.risk.maxTradesPerDay}`;
      document.getElementById('riskConsecLossDisplay').textContent = `Stops seguidos: ${__eqDeps.state.risk.consecutiveLosses} / ${__eqDeps.state.risk.maxConsecutiveLosses}`;

      const posBox = document.getElementById('openPositionsContainer');
      if (posBox) {
        posBox.innerHTML = __eqDeps.state.openPositions.length ? __eqDeps.state.openPositions.map((p) => {
          const entry = Number(p.entry ?? p.entryPrice);
          const curP = Number(__eqDeps.state.livePrices[p.symbol] || p.lastPrice || p.currentPrice || p.entry || p.entryPrice);
          const remQty = Number(p.remQty ?? p.qtyOpen ?? p.remainingQty);
          const realizedUsd = Number(p.realizedUsd ?? p.realizedPnlUsd ?? 0);
          const dir = String(p.side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
          const pnlReady = Number.isFinite(entry) && entry > 0 && Number.isFinite(curP) && curP > 0 &&
            Number.isFinite(remQty) && remQty >= 0 && Number.isFinite(realizedUsd);
          const uPnl = pnlReady ? realizedUsd + (curP - entry) * dir * remQty : null;
          const stop = p.activeStop ?? p.stop ?? p.stopPrice;
          const surf = p.target2 ?? p.target ?? p.surfTarget ?? p.targetPrice;
          return `
            <div class="bg-terminal-950 border ${p.hitLiq1 || p.beLocked ? 'border-[#22c55e]/50' : 'border-terminal-800'} rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div class="flex items-center gap-2">
                  <strong class="text-white">${p.symbol}</strong>
                  <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${String(p.side || 'LONG').toUpperCase() === 'LONG' ? 'badge-good' : 'badge-bad'}">${String(p.side || 'LONG').toUpperCase()}</span>
                  ${p.hitLiq1 || p.partialTaken || p.beLocked ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold badge-great">🛡️ BE ATIVO</span>' : ''}
                </div>
                <div class="text-[10px] text-[#8a8a95] mt-0.5">Ent:${(0, __eqDeps.fmtPrice)(entry)} · Live:${(0, __eqDeps.fmtPrice)(curP)} · Stop:${(0, __eqDeps.fmtPrice)(stop)} · Surf:${(0, __eqDeps.fmtPrice)(surf)}</div>
              </div>
              <div class="flex items-center gap-2">
                <strong class="${pnlReady ? (0, __eqDeps.signedToneText)(uPnl, 80, 1, -1, -40) : 'text-[#8a8a95]'}">${pnlReady ? ((uPnl >= 0 ? '+' : '') + '$' + uPnl.toFixed(2)) : 'PnL indisponível'}</strong>
                <button type="button" onclick="window.closePaperPositionManual('${p.id}')" class="px-2.5 py-1 rounded-lg badge-bad text-[10px] font-bold">Fechar</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3 border border-terminal-800">Nenhuma posição aberta no Paper Bot.</div>';
      }

      const jBox = document.getElementById('journalTableWrap');
      if (jBox) {
        jBox.innerHTML = __eqDeps.state.journal.length ? `
          <table class="w-full text-left font-mono text-[11px] border-collapse">
            <thead><tr class="border-b border-terminal-800 text-[#8a8a95] text-[10px]"><th class="py-2 px-2">Ativo</th><th class="py-2 px-2">Lado</th><th class="py-2 px-2">Ent ➔ Saída</th><th class="py-2 px-2">Motivo</th><th class="py-2 px-2 text-right">PnL Líq.</th></tr></thead>
            <tbody class="divide-y divide-terminal-800/60">
              ${__eqDeps.state.journal.slice(0, 20).map((j) => `
                <tr>
                  <td class="py-2 px-2 font-bold text-white">${j.symbol}</td>
                  <td class="py-2 px-2 ${j.side === 'LONG' ? 'sem-good' : 'sem-bad'}">${j.side}</td>
                  <td class="py-2 px-2 text-[#e4e4e7]">$${(0, __eqDeps.fmtPrice)(j.entry)} ➔ $${(0, __eqDeps.fmtPrice)(j.exitPrice)}</td>
                  <td class="py-2 px-2 text-[#8a8a95]">${j.reason}</td>
                  <td class="py-2 px-2 text-right font-bold ${(0, __eqDeps.signedToneText)(j.netUsd, 80, 1, -1, -40)}">${j.netUsd >= 0 ? '+' : ''}$${j.netUsd.toFixed(2)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="text-xs text-[#8a8a95] py-2">Nenhum trade encerrado ainda.</div>';
      }
      window.recalcPosition();
    }

function syncGlobalMasterStrategyBanner() {
      const banner = document.getElementById('globalStrategyBanner');
      const nameEl = document.getElementById('globalStrategyName');
      const metaEl = document.getElementById('globalStrategyMeta');
      if (!banner || !nameEl) return;
      const master = window.EncryptosBacktestEngine?.getGlobalPanelStrategy?.();
      if (master) {
        banner.classList.remove('hidden');
        nameEl.textContent = master.name;
        if (metaEl) {
          metaEl.textContent = `${master.originSymbol ? `Origem: ${master.originSymbol} • ` : ''}Surf: ${master.riskPid} • Ativa no Loop & Lote`;
        }
      } else {
        banner.classList.add('hidden');
      }
    }

    return { checkRiskGuards, fillCalculator, closePaperPosition, renderRiskAndPaperBot, syncGlobalMasterStrategyBanner };
  };
})(window);
 + uPnl.toFixed(2)) : 'PnL indisponível'}</strong>
                <button type="button" onclick="window.closePaperPositionManual('${p.id}')" class="px-2.5 py-1 rounded-lg badge-bad text-[10px] font-bold">Fechar</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3 border border-terminal-800">Nenhuma posição aberta no Paper Bot.</div>';
      }

      const jBox = document.getElementById('journalTableWrap');
      if (jBox) {
        jBox.innerHTML = __eqDeps.state.journal.length ? `
          <table class="w-full text-left font-mono text-[11px] border-collapse">
            <thead><tr class="border-b border-terminal-800 text-[#8a8a95] text-[10px]"><th class="py-2 px-2">Ativo</th><th class="py-2 px-2">Lado</th><th class="py-2 px-2">Ent ➔ Saída</th><th class="py-2 px-2">Motivo</th><th class="py-2 px-2 text-right">PnL Líq.</th></tr></thead>
            <tbody class="divide-y divide-terminal-800/60">
              ${__eqDeps.state.journal.slice(0, 20).map((j) => `
                <tr>
                  <td class="py-2 px-2 font-bold text-white">${j.symbol}</td>
                  <td class="py-2 px-2 ${j.side === 'LONG' ? 'sem-good' : 'sem-bad'}">${j.side}</td>
                  <td class="py-2 px-2 text-[#e4e4e7]">$${(0, __eqDeps.fmtPrice)(j.entry)} ➔ $${(0, __eqDeps.fmtPrice)(j.exitPrice)}</td>
                  <td class="py-2 px-2 text-[#8a8a95]">${j.reason}</td>
                  <td class="py-2 px-2 text-right font-bold ${(0, __eqDeps.signedToneText)(j.netUsd, 80, 1, -1, -40)}">${j.netUsd >= 0 ? '+' : ''}$${j.netUsd.toFixed(2)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="text-xs text-[#8a8a95] py-2">Nenhum trade encerrado ainda.</div>';
      }
      window.recalcPosition();
    }

function syncGlobalMasterStrategyBanner() {
      const banner = document.getElementById('globalStrategyBanner');
      const nameEl = document.getElementById('globalStrategyName');
      const metaEl = document.getElementById('globalStrategyMeta');
      if (!banner || !nameEl) return;
      const master = window.EncryptosBacktestEngine?.getGlobalPanelStrategy?.();
      if (master) {
        banner.classList.remove('hidden');
        nameEl.textContent = master.name;
        if (metaEl) {
          metaEl.textContent = `${master.originSymbol ? `Origem: ${master.originSymbol} • ` : ''}Surf: ${master.riskPid} • Ativa no Loop & Lote`;
        }
      } else {
        banner.classList.add('hidden');
      }
    }

    return { checkRiskGuards, fillCalculator, closePaperPosition, renderRiskAndPaperBot, syncGlobalMasterStrategyBanner };
  };
})(window);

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

function closePaperPosition(pos, exitPrice, reason) {
      const idx = __eqDeps.state.openPositions.findIndex((p) => p.id === pos.id);
      if (idx === -1) return;
      const dir = pos.side === 'LONG' ? 1 : -1;
      const legPnl = (exitPrice - pos.entry) * dir * pos.remQty;
      const fees = (pos.entry + exitPrice) * pos.initialQty * (pos.feeFrac / 2);
      const netUsd = Number((pos.realizedUsd + legPnl - fees).toFixed(2));

      __eqDeps.state.openPositions.splice(idx, 1);
      __eqDeps.state.risk.currentEquity = Number((__eqDeps.state.risk.currentEquity + netUsd).toFixed(2));
      if (netUsd < 0) __eqDeps.state.risk.consecutiveLosses += 1;
      else __eqDeps.state.risk.consecutiveLosses = 0;

      __eqDeps.state.journal.unshift({
        id: pos.id, closedAt: new Date().toISOString(), symbol: pos.symbol, side: pos.side,
        viaLabel: pos.viaLabel, entry: pos.entry, exitPrice, qty: pos.initialQty,
        hitLiq1: pos.hitLiq1, reason, netUsd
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
          const curP = __eqDeps.state.livePrices[p.symbol] || p.lastPrice || p.entry;
          const dir = p.side === 'LONG' ? 1 : -1;
          const uPnl = p.realizedUsd + (curP - p.entry) * dir * p.remQty;
          return `
            <div class="bg-terminal-950 border ${p.hitLiq1 ? 'border-[#22c55e]/50' : 'border-terminal-800'} rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div class="flex items-center gap-2">
                  <strong class="text-white">${p.symbol}</strong>
                  <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${p.side === 'LONG' ? 'badge-good' : 'badge-bad'}">${p.side}</span>
                  ${p.hitLiq1 ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold badge-great">🛡️ BE ATIVO</span>' : ''}
                </div>
                <div class="text-[10px] text-[#8a8a95] mt-0.5">Ent:$${(0, __eqDeps.fmtPrice)(p.entry)} · Live:$${(0, __eqDeps.fmtPrice)(curP)} · Stop:$${(0, __eqDeps.fmtPrice)(p.activeStop)} · Surf:$${(0, __eqDeps.fmtPrice)(p.target2)}</div>
              </div>
              <div class="flex items-center gap-2">
                <strong class="${(0, __eqDeps.signedToneText)(uPnl, 80, 1, -1, -40)}">${uPnl >= 0 ? '+' : ''}$${uPnl.toFixed(2)}</strong>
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

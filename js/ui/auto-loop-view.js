(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalLoop = function (__eqDeps) {

function publishAutoLoopRuntimeStatus(summary) {
      const s = summary || __eqDeps.autoLoopCtrl?.getStateSummary?.();
      const statusApi = window.EncryptosEngineRuntimeStatus;
      if (!s || !statusApi || typeof statusApi.publish !== 'function') return;
      const configUpdatedAt = Number(s.configUpdatedAt) || 0;
      statusApi.publish('autoLoop', {
        enabled: s.enabled === true,
        runningCycle: s.runningCycle === true,
        cycleCount: Number(s.cycleCount) || 0,
        lastRunTs: Number(s.lastRunTs) || 0,
        lastEvaluatedCount: Number(s.lastEvaluatedCount) || 0,
        intervalSec: Number(s.intervalSec) || 180,
        tf: String(s.tf || '15m'),
        configSource: 'localStorage',
        configRevision: configUpdatedAt ? 'local-' + configUpdatedAt : '',
        configUpdatedAt
      });
    }

    function renderAutoLoopStatusUI(summary) {
      const s = summary || __eqDeps.autoLoopCtrl?.getStateSummary?.();
      if (!s) return;
      publishAutoLoopRuntimeStatus(s);
      const badge = document.getElementById('autoLoopStatusBadge');
      const btn = document.getElementById('btnToggleAutoLoop');
      const meta = document.getElementById('autoLoopMetaText');
      const logEl = document.getElementById('autoLoopHitsLog');
      if (badge) {
        badge.textContent = s.runningCycle ? 'VARRENDO...' : s.enabled ? `ATIVO (${(s.intervalSec / 60).toFixed(0)}m)` : 'PAUSADO';
        badge.className = s.runningCycle
          ? 'px-2 py-0.5 rounded-full text-[10px] font-bold badge-warn'
          : s.enabled
            ? 'px-2 py-0.5 rounded-full text-[10px] font-bold badge-great'
            : 'px-2 py-0.5 rounded-full text-[10px] font-bold badge-neutral';
      }
      if (btn) {
        btn.textContent = s.enabled ? '⏸️ Pausar Loop' : '▶️ Ligar Loop';
        btn.className = s.enabled
          ? 'px-3 py-1.5 rounded-xl badge-bad font-extrabold transition'
          : 'px-3 py-1.5 rounded-xl badge-good font-extrabold transition';
      }
      if (btn) {
        btn.textContent = s.enabled ? '⏸️ Pausar Loop' : '▶️ Ligar Loop';
        btn.className = s.enabled
          ? 'px-3 py-1.5 rounded-xl bg-[#ff4d6d]/15 hover:bg-[#ff4d6d]/25 text-[#ff4d6d] border border-[#ff4d6d]/40 font-extrabold transition'
          : 'px-3 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 text-[#00d992] border border-[#00d992]/40 font-extrabold transition';
      }
      if (meta) {
        const lastTxt = s.lastRunTs ? `Último ciclo: ${new Date(s.lastRunTs).toLocaleTimeString('pt-BR')} (${s.lastEvaluatedCount || 0} pares)` : 'Aguardando 1º ciclo';
        meta.textContent = `TF ${String(s.tf || '5m').toUpperCase()} • Score ≥ ${s.minScoreAPlus || 74} • ${lastTxt}`;
      }
      if (logEl) {
        if (Array.isArray(s.recentHits) && s.recentHits.length) {
          logEl.innerHTML = s.recentHits.slice(0, 5).map((h) => `
            <div class="flex items-center justify-between py-1 border-b border-terminal-800/60 last:border-0">
              <span class="text-[#00d992] font-bold">${h.symbol} (${h.plan?.side || 'LONG'} • ${h.score}pts)</span>
              <span class="text-[#7c8b9e]">${new Date(h.ts).toLocaleTimeString('pt-BR')}</span>
            </div>
          `).join('');
        } else if (Array.isArray(s.auditLog) && s.auditLog.length) {
          logEl.textContent = s.auditLog[0].msg;
        } else {
          logEl.textContent = 'Nenhum sinal A+ disparado pelo loop neste turno ainda.';
        }
      }
    }

function initAutoLoopBridge() {
      if (!window.EncryptosAutoLoop || __eqDeps.autoLoopCtrl) {
        if (!window.EncryptosAutoLoop) {
          const meta = document.getElementById('autoLoopMetaText');
          if (meta) meta.textContent = '⚠️ Aguardando js/strategy/auto-scanner-loop.js e js/strategy/backtest-engine.js na pasta js/ do GitHub Pages.';
        }
        return;
      }
      __eqDeps.autoLoopCtrl = new window.EncryptosAutoLoop.AutoScannerLoopController(() => ({
        validAssets: __eqDeps.state.validAssets,
        getRawAsset: (sym) => __eqDeps.state.rawSymbolsMap[(0, __eqDeps.normSym)(sym)] || null,
        getFundingRate: (sym) => __eqDeps.state.liveFundingMap[(0, __eqDeps.normSym)(sym)]?.rate ?? null,
        getEquity: () => __eqDeps.state.risk.currentEquity,
        toast: __eqDeps.showToast,
        dispatchToPaperBot: (hit) => {
          if (!hit?.plan || __eqDeps.state.openPositions.some((p) => p.symbol === hit.symbol)) return false;
          if (!(0, __eqDeps.checkRiskGuards)().ok) return false;
          __eqDeps.state.openPositions.unshift({
            id: 'PB-' + Date.now().toString().slice(-6),
            symbol: hit.symbol,
            side: hit.plan.side || 'LONG',
            viaLabel: `Auto-Loop ${String(hit.tf || '5m').toUpperCase()} (${hit.score}pts)`,
            initialQty: hit.indicativeQty || 1,
            remQty: hit.indicativeQty || 1,
            entry: hit.plan.entry,
            activeStop: hit.plan.stop,
            target1: hit.plan.liq1,
            target2: hit.plan.target,
            hitLiq1: false,
            realizedUsd: 0,
            feeFrac: 0.0015,
            openedAt: new Date().toISOString(),
            lastPrice: hit.plan.entry
          });
          __eqDeps.state.risk.tradesToday += 1;
          (0, __eqDeps.saveRiskState)();
          (0, __eqDeps.renderRiskAndPaperBot)();
          (0, __eqDeps.connectLiveWebSocket)();
          return true;
        }
      }));
      window.addEventListener('eq2:loop-state', (ev) => (0, __eqDeps.renderAutoLoopStatusUI)(ev?.detail));
      const selInt = document.getElementById('autoLoopIntervalSel');
      const selTf = document.getElementById('autoLoopTfSel');
      if (selInt) selInt.value = String(__eqDeps.autoLoopCtrl.cfg.intervalSec || 180);
      if (selTf) selTf.value = String(__eqDeps.autoLoopCtrl.cfg.tf || '5m');
      (0, __eqDeps.renderAutoLoopStatusUI)(__eqDeps.autoLoopCtrl.getStateSummary());
      if (!__eqDeps.engineRuntimeStatusTimerId && window.EncryptosEngineRuntimeStatus?.publish) {
        const publishHeartbeat = () => publishAutoLoopRuntimeStatus(__eqDeps.autoLoopCtrl?.getStateSummary?.());
        publishHeartbeat();
        __eqDeps.engineRuntimeStatusTimerId = window.setInterval(publishHeartbeat, 15000);
      }
      if (__eqDeps.autoLoopCtrl.cfg.enabled) __eqDeps.autoLoopCtrl.startTimer();
    }

    return { renderAutoLoopStatusUI, initAutoLoopBridge };
  };
})(window);

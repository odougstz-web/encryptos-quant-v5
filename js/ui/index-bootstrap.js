/**
 * ENCRYPTOS QUANT v5 — BOOTSTRAP DO TERMINAL PRINCIPAL & AUTO-LOADER DO SUPER PAINEL ENSEMBLE
 * Arquivo Oficial: js/ui/index-bootstrap.js (v1.1.0)
 * Padrão IIFE Zero-Build • Safari iOS Safe • Conecta Estado Local + Nuvem ao Super Funil 3-Engines
 */
(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalBoot = function (__eqDeps) {

    function syncSuperEnsembleNow() {
      try {
        if (root && root.EncryptosSuperEnsemble) {
          if (typeof root.EncryptosSuperEnsemble.evaluateSuperFunnel === 'function') {
            root.EncryptosSuperEnsemble.evaluateSuperFunnel();
          }
          if (typeof root.EncryptosSuperEnsemble.refreshTop5DeepAudit === 'function') {
            root.EncryptosSuperEnsemble.refreshTop5DeepAudit(false);
          }
        }
      } catch (_) {}
    }

    function ensureSuperEnsembleLoaded() {
      try {
        if (__eqDeps && __eqDeps.state) {
          root.__EQ_TERMINAL_STATE__ = __eqDeps.state;
          if (!root.state) root.state = __eqDeps.state;
        }
        if (root.EncryptosSuperEnsemble) {
          syncSuperEnsembleNow();
          return;
        }
        if (typeof document === 'undefined' || document.getElementById('eq-super-ensemble-loader')) {
          return;
        }
        var loadPanel = function () {
          if (root.EncryptosSuperEnsemble || document.getElementById('eq-super-ensemble-loader')) {
            syncSuperEnsembleNow();
            return;
          }
          var sc = document.createElement('script');
          sc.id = 'eq-super-ensemble-loader';
          sc.src = './js/ui/super-ensemble-panel.js?v=1.5.0';
          sc.async = true;
          sc.onload = syncSuperEnsembleNow;
          (document.head || document.documentElement).appendChild(sc);
        };
        if (root.EncryptosStrategyPlaybook) {
          loadPanel();
        } else if (!document.getElementById('eq-strategy-playbook-loader')) {
          var playbookScript = document.createElement('script');
          playbookScript.id = 'eq-strategy-playbook-loader';
          playbookScript.src = './js/strategy/strategy-playbook.js?v=1.0.0';
          playbookScript.async = true;
          playbookScript.onload = loadPanel;
          (document.head || document.documentElement).appendChild(playbookScript);
        }
      } catch (_) {}
    }

    function installIngestBridge() {
      try {
        var origParse = __eqDeps && __eqDeps.parseAndIngestRawText;
        if (typeof origParse !== 'function' || origParse.__seWrapped) return;
        var wrappedParse = async function (rawText, sourceLabel, saveDb) {
          var ok = await origParse(rawText, sourceLabel, saveDb);
          if (ok) {
            if (__eqDeps && __eqDeps.state) {
              root.__EQ_TERMINAL_STATE__ = __eqDeps.state;
              if (!root.state) root.state = __eqDeps.state;
            }
            syncSuperEnsembleNow();
          }
          return ok;
        };
        wrappedParse.__seWrapped = true;
        __eqDeps.parseAndIngestRawText = wrappedParse;
      } catch (_) {}
    }

    async function boot() {
      installIngestBridge();
      ensureSuperEnsembleLoaded();

      (0, __eqDeps.loadRiskState)();
      var cacheBtn = document.getElementById('btnOpenCacheModal');
      if (cacheBtn) {
        cacheBtn.addEventListener('click', function () {
          (0, __eqDeps.renderCacheModalList)();
          var modal = document.getElementById('cacheModal');
          if (modal) modal.classList.remove('hidden');
        });
      }

      (0, __eqDeps.syncLiveFundingRates)();
      (0, __eqDeps.initAutoLoopBridge)();
      (0, __eqDeps.syncGlobalMasterStrategyBanner)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      if (typeof root.checkPendingExternalOrder === 'function') {
        root.checkPendingExternalOrder(false);
      }

      root.addEventListener('storage', function (ev) {
        if (ev.key === __eqDeps.PENDING_ORDER_KEY && typeof root.checkPendingExternalOrder === 'function') {
          root.checkPendingExternalOrder(false);
        }
        if (ev.key === 'eq_active_panel_strategy_v1' || ev.key === 'eq_tv_saved_dna_v1') {
          (0, __eqDeps.syncGlobalMasterStrategyBanner)();
        }
      });
      root.addEventListener('eq:panel-master-changed', __eqDeps.syncGlobalMasterStrategyBanner);

      var saved = await (0, __eqDeps.listSnapshotsFromDb)();
      if (saved && saved.length && saved[0].rawJson) {
        await (0, __eqDeps.parseAndIngestRawText)(saved[0].rawJson, 'Cache: ' + saved[0].source, false);
      } else if (typeof root.loadDemoSnapshot === 'function') {
        root.loadDemoSnapshot();
      }

      syncSuperEnsembleNow();
    }

    return { boot: boot };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
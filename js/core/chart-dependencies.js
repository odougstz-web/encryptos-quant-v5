(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartDependencies = function (__eqDeps) {

async function fetchJson(url, signal) {
      try {
        const res = await fetch(url, signal ? { signal } : undefined);
        return res.ok ? await res.json() : null;
      } catch (_) { return null; }
    }

function isTvLibValid() {
      return Boolean(window.LightweightCharts && typeof window.LightweightCharts.createChart === 'function');
    }

function loadScriptTag(src, timeoutMs = 7500) {
      return new Promise((resolve) => {
        let settled = false;
        const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
        const timer = setTimeout(() => done((0, __eqDeps.isTvLibValid)()), timeoutMs);
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.crossOrigin = 'anonymous';
        sc.onload = () => { clearTimeout(timer); done((0, __eqDeps.isTvLibValid)()); };
        sc.onerror = () => { clearTimeout(timer); done(false); };
        document.head.appendChild(sc);
      });
    }

async function ensureChartLib() {
      if ((0, __eqDeps.isTvLibValid)()) return true;
      try {
        const desc = Object.getOwnPropertyDescriptor(window, 'LightweightCharts');
        if (desc && (desc.get || desc.set) && !(0, __eqDeps.isTvLibValid)()) delete window.LightweightCharts;
      } catch (_) {}
      const cdns = [
        'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js',
        'https://fastly.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js',
        'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js'
      ];
      for (const url of cdns) {
        const ok = await (0, __eqDeps.loadScriptTag)(url);
        if (ok && (0, __eqDeps.isTvLibValid)()) return true;
      }
      return (0, __eqDeps.isTvLibValid)();
    }

function isEngineValid() {
      return Boolean(
        window.EncryptosBacktestEngine &&
        typeof window.EncryptosBacktestEngine.runFullOptimization === 'function' &&
        typeof window.EncryptosBacktestEngine.buildFeatureMatrix === 'function'
      );
    }

function updateEngineStatusBadge(ok, verText = '') {
      const el = document.getElementById('hdr-engine-badge');
      if (!el) return;
      if (ok) {
        el.textContent = `⚙️ v${verText || window.EncryptosBacktestEngine?.VERSION || '3.9'}`;
        el.className = 'hidden xl:inline-flex shrink-0 px-1.5 py-0.5 rounded-md badge-good font-mono text-[9.5px] font-bold';
      } else {
        el.textContent = '⚠️ Engine OFF';
        el.className = 'hidden xl:inline-flex shrink-0 px-1.5 py-0.5 rounded-md badge-bad font-mono text-[9.5px] font-bold';
      }
    }

function loadEngineScriptOnce(src, timeoutMs = 5500) {
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
        const tm = setTimeout(() => finish((0, __eqDeps.isEngineValid)()), timeoutMs);
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.onload = () => { clearTimeout(tm); finish((0, __eqDeps.isEngineValid)()); };
        sc.onerror = () => { clearTimeout(tm); finish(false); };
        document.head.appendChild(sc);
      });
    }

    return { fetchJson, isTvLibValid, loadScriptTag, ensureChartLib, isEngineValid, updateEngineStatusBadge, loadEngineScriptOnce };
  };
})(window);

(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartFormat = function (__eqDeps) {

function scoreToneText(score) {
      if (score >= 76) return 'sem-great';
      if (score >= 62) return 'sem-good';
      if (score >= 45) return 'sem-neutral';
      if (score >= 30) return 'sem-warn';
      return 'sem-bad';
    }

function scoreToneBadge(score) {
      if (score >= 76) return 'badge-great';
      if (score >= 62) return 'badge-good';
      if (score >= 45) return 'badge-neutral';
      if (score >= 30) return 'badge-warn';
      return 'badge-bad';
    }

function signedToneText(v, greatAt = 4.0, goodAt = 0.25, warnAt = -0.25, badAt = -3.0) {
      if (!Number.isFinite(v)) return 'sem-neutral';
      if (v >= greatAt) return 'sem-great';
      if (v >= goodAt) return 'sem-good';
      if (v > warnAt) return 'sem-neutral';
      if (v > badAt) return 'sem-warn';
      return 'sem-bad';
    }

function winRateToneText(wr) {
      if (!Number.isFinite(wr)) return 'sem-neutral';
      if (wr >= 72) return 'sem-great';
      if (wr >= 58) return 'sem-good';
      if (wr >= 46) return 'sem-neutral';
      if (wr >= 35) return 'sem-warn';
      return 'sem-bad';
    }

function normSym(raw) {
      let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
      return s || 'BTCUSDT';
    }

function fmtPrice(p) {
      if (!Number.isFinite(p) || p <= 0) return '--';
      if (p >= 10000) return p.toFixed(1);
      if (p >= 100) return p.toFixed(2);
      if (p >= 1) return p.toFixed(3);
      if (p >= 0.01) return p.toFixed(5);
      const decimals = Math.min(16, Math.max(6, 6 - Math.floor(Math.log10(p))));
      return p.toFixed(decimals);
    }

function fmtUsd(v) {
      if (!Number.isFinite(v)) return '--';
      const abs = Math.abs(v);
      const sign = v < 0 ? '-' : '';
      if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2) + 'B';
      if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2) + 'M';
      if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(0) + 'K';
      return sign + '$' + abs.toFixed(0);
    }

function fmtSigned(v, dec = 2, suf = '') {
      if (v === null || v === undefined || !Number.isFinite(v)) return '--';
      return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
    }

function escapeHtml(str) {
      return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

function safeLsGet(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (_) { return fallback; }
    }

function safeLsSet(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
    }

function sanitizeSeriesData(arr) {
      if (!Array.isArray(arr) || !arr.length) return [];
      const byTime = new Map();
      for (const item of arr) {
        if (!item || !Number.isFinite(item.time)) continue;
        byTime.set(item.time, item);
      }
      return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    }

function loadEassetsToggles() {
      const defaults = {};
      const initialOn = new Set(['trades_second', 'exp_btc', 'lsr', 'oi']);
      __eqDeps.EASSETS_METRICS.forEach((m) => { defaults[m.key] = initialOn.has(m.key); });
      const saved = (0, __eqDeps.safeLsGet)('eq_tv_eassets_toggles_v3', null);
      return (saved && typeof saved === 'object') ? { ...defaults, ...saved } : defaults;
    }

function getInitialSymbol() {
      try {
        const q = new URLSearchParams(window.location.search).get('symbol');
        if (q) return (0, __eqDeps.normSym)(q);
      } catch (_) {}
      try {
        const last = localStorage.getItem('eq_tv_last_sym');
        if (last) return (0, __eqDeps.normSym)(last);
      } catch (_) {}
      return 'BTCUSDT';
    }

function cacheDomRefs() {
      __eqDeps.DOM.mount = document.getElementById('tv-chart-mount');
      __eqDeps.DOM.stage = document.getElementById('chart-stage');
      __eqDeps.DOM.heatmapCanvas = document.getElementById('heatmap-overlay-canvas');
      __eqDeps.DOM.flowWrap = document.getElementById('flow-panel-wrap');
      __eqDeps.DOM.flowCanvasBox = document.getElementById('flow-canvas-box');
      __eqDeps.DOM.flowCanvas = document.getElementById('flow-canvas');
      __eqDeps.DOM.flowDiag = document.getElementById('flow-diagnosis');
      __eqDeps.DOM.hdrPrice = document.getElementById('hdr-price');
      __eqDeps.DOM.hdrChg = document.getElementById('hdr-chg');
      __eqDeps.DOM.legSym = document.getElementById('leg-sym');
      __eqDeps.DOM.legOhlc = document.getElementById('leg-ohlc');
      __eqDeps.DOM.legO = document.getElementById('leg-o');
      __eqDeps.DOM.legH = document.getElementById('leg-h');
      __eqDeps.DOM.legL = document.getElementById('leg-l');
      __eqDeps.DOM.legC = document.getElementById('leg-c');
      __eqDeps.DOM.sidebar = document.getElementById('right-sidebar');
      __eqDeps.DOM.backdrop = document.getElementById('sidebar-backdrop');
    }

function showToast(msg, tone = 'info') {
      const wrap = document.getElementById('toast-wrap');
      if (!wrap) return;
      const cls = tone === 'ok' || tone === 'success'
        ? 'bg-[#0c0c0e]/95 border-[#00ff88]/50 text-[#00ff88]'
        : tone === 'err' || tone === 'error'
          ? 'bg-[#0c0c0e]/95 border-[#ff1e42]/55 text-[#ff1e42]'
          : tone === 'warn'
            ? 'bg-[#0c0c0e]/95 border-[#f97316]/55 text-[#f97316]'
            : 'bg-[#0c0c0e]/95 border-[#32323b] text-[#e4e4e7]';
      const el = document.createElement('div');
      el.className = `pointer-events-auto px-3 py-2 rounded-xl border font-mono text-[11px] shadow-xl backdrop-blur-md transition-opacity duration-300 ${cls}`;
      el.textContent = msg;
      wrap.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
      }, 3200);
    }

function setLoading(visible, text = '') {
      const pill = document.getElementById('chart-loading-pill');
      if (!pill) return;
      if (text) pill.textContent = text;
      pill.classList.toggle('hidden', !visible);
    }

function copyTextSafe(text, okMsg) {
      const fb = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          document.execCommand('copy');
          ta.remove();
          (0, __eqDeps.showToast)(okMsg, 'ok');
        } catch (_) { (0, __eqDeps.showToast)(okMsg, 'ok'); }
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => (0, __eqDeps.showToast)(okMsg, 'ok')).catch(fb);
      } else fb();
    }

    return { scoreToneText, scoreToneBadge, signedToneText, winRateToneText, normSym, fmtPrice, fmtUsd, fmtSigned, escapeHtml, safeLsGet, safeLsSet, sanitizeSeriesData, loadEassetsToggles, getInitialSymbol, cacheDomRefs, showToast, setLoading, copyTextSafe };
  };
})(window);

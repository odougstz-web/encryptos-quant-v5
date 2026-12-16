(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestFormat = function (__eqDeps) {

function signedToneText(v, greatAt = 12, goodAt = 0.25, warnAt = -0.25, badAt = -8) {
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
      if (wr >= 45) return 'sem-neutral';
      if (wr >= 32) return 'sem-warn';
      return 'sem-bad';
    }

function scoreToneBadge(score) {
      if (score >= 76) return 'badge-great';
      if (score >= 64) return 'badge-good';
      if (score >= 46) return 'badge-neutral';
      if (score >= 32) return 'badge-warn';
      return 'badge-bad';
    }

function showToast(msg, tone = 'info') {
      const wrap = document.getElementById('toast-wrap');
      if (!wrap) return;
      const cls = tone === 'ok'
        ? 'bg-[#0c0c0e]/95 border-[#00ff88]/50 text-[#00ff88]'
        : tone === 'err'
          ? 'bg-[#0c0c0e]/95 border-[#ff1e42]/55 text-[#ff1e42]'
          : 'bg-[#0c0c0e]/95 border-[#32323b] text-[#e4e4e7]';
      const el = document.createElement('div');
      el.className = `pointer-events-auto px-3.5 py-2.5 rounded-2xl border font-mono text-xs shadow-2xl backdrop-blur-md transition-opacity duration-300 ${cls}`;
      el.textContent = msg;
      wrap.appendChild(el);
      setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, 3400);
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
      return p.toFixed(6);
    }

function fmtSigned(v, dec = 1, suf = '') {
      if (!Number.isFinite(v)) return '--';
      return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
    }

function copyTextSafe(text, okMsg) {
      const fallback = () => {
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
        } catch (_) { (0, __eqDeps.showToast)('Ordem salva na Ponte do Terminal!', 'ok'); }
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => (0, __eqDeps.showToast)(okMsg, 'ok')).catch(fallback);
      } else fallback();
    }

async function fetchJson(url) {
      let controller = null, timeoutId = null;
      try {
        if (typeof AbortController === 'function') {
          controller = new AbortController();
          timeoutId = setTimeout(() => controller.abort(), 12000);
        }
        const res = await fetch(url, {
          cache: 'no-store',
          signal: controller ? controller.signal : undefined
        });
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
      }
    }

    return { signedToneText, winRateToneText, scoreToneBadge, showToast, normSym, fmtPrice, fmtSigned, copyTextSafe, fetchJson };
  };
})(window);

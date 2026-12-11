(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyFormat = function (__eqDeps) {

function showToast(msg, tone = 'info') {
      const wrap = document.getElementById('toast-wrap');
      if (!wrap) return;
      const cls = tone === 'ok'
        ? 'bg-[#0b1f18]/95 border-[#00d992]/50 text-[#00d992]'
        : tone === 'err'
          ? 'bg-[#260f16]/95 border-[#ff4d6d]/50 text-[#ff4d6d]'
          : 'bg-terminal-900/95 border-[#38bdf8]/40 text-[#edf2f7]';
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
        } catch (_) {
          (0, __eqDeps.showToast)('Ordem salva na Ponte do Terminal!', 'ok');
        }
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => (0, __eqDeps.showToast)(okMsg, 'ok')).catch(fallback);
      } else {
        fallback();
      }
    }

async function fetchJson(url) {
      try {
        const res = await fetch(url);
        return res.ok ? await res.json() : null;
      } catch (_) {
        return null;
      }
    }

    return { showToast, normSym, fmtPrice, fmtSigned, copyTextSafe, fetchJson };
  };
})(window);

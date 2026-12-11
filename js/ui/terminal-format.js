(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalFormat = function (__eqDeps) {

function scoreToneText(score, isExhausted = false) {
      if (isExhausted || score < 32) return 'sem-bad';
      if (score >= 76) return 'sem-great';
      if (score >= 62) return 'sem-good';
      if (score >= 45) return 'sem-neutral';
      return 'sem-warn';
    }

function scoreToneBadge(score, isExhausted = false) {
      if (isExhausted || score < 32) return 'badge-bad';
      if (score >= 76) return 'badge-great';
      if (score >= 62) return 'badge-good';
      if (score >= 45) return 'badge-neutral';
      return 'badge-warn';
    }

function pillarToneText(pts) {
      if (pts >= 21) return 'sem-great';
      if (pts >= 15) return 'sem-good';
      if (pts >= 9) return 'sem-neutral';
      if (pts >= 5) return 'sem-warn';
      return 'sem-bad';
    }

function signedToneText(v, greatAt = 3.0, goodAt = 0.25, warnAt = -0.25, badAt = -2.5) {
      if (!Number.isFinite(v)) return 'sem-neutral';
      if (v >= greatAt) return 'sem-great';
      if (v >= goodAt) return 'sem-good';
      if (v > warnAt) return 'sem-neutral';
      if (v > badAt) return 'sem-warn';
      return 'sem-bad';
    }

function lsrTrendToneText(v) {
      // LSR caindo é positivo (short squeeze), LSR subindo é negativo (varejo comprando)
      if (!Number.isFinite(v)) return 'sem-neutral';
      if (v <= -3.0) return 'sem-great';
      if (v <= -0.3) return 'sem-good';
      if (v < 0.3) return 'sem-neutral';
      if (v < 2.5) return 'sem-warn';
      return 'sem-bad';
    }

function tpsRatioToneText(r) {
      if (!Number.isFinite(r)) return 'sem-neutral';
      if (r >= 2.0) return 'sem-great';
      if (r >= 1.35) return 'sem-good';
      if (r >= 0.9) return 'sem-neutral';
      if (r >= 0.65) return 'sem-warn';
      return 'sem-bad';
    }

function rsiToneText(rsi) {
      if (!Number.isFinite(rsi)) return 'sem-neutral';
      if (rsi > 74 || rsi < 24) return 'sem-bad';
      if (rsi > 69 || rsi < 30) return 'sem-warn';
      if (rsi >= 52 && rsi <= 66) return 'sem-good';
      return 'sem-neutral';
    }

function showToast(msg, tone = 'info') {
      const wrap = document.getElementById('toastContainer');
      if (!wrap) return;
      const cls = tone === 'success'
        ? 'bg-[#0c0c0e]/95 border-[#00ff88]/50 text-[#00ff88]'
        : tone === 'error'
          ? 'bg-[#0c0c0e]/95 border-[#ff1e42]/55 text-[#ff1e42]'
          : tone === 'warn'
            ? 'bg-[#0c0c0e]/95 border-[#f97316]/55 text-[#f97316]'
            : 'bg-[#0c0c0e]/95 border-[#32323b] text-[#e4e4e7]';
      const el = document.createElement('div');
      el.className = `pointer-events-auto border rounded-2xl px-3.5 py-2.5 text-xs font-mono shadow-2xl backdrop-blur-md transition-all duration-300 ${cls}`;
      el.textContent = msg;
      wrap.appendChild(el);
      setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, 3600);
    }

function fmtPrice(p) {
      if (!Number.isFinite(p) || p <= 0) return '--';
      if (p >= 10000) return p.toFixed(1);
      if (p >= 100) return p.toFixed(2);
      if (p >= 1) return p.toFixed(3);
      if (p >= 0.01) return p.toFixed(5);
      return p.toFixed(6);
    }

function fmtUsd(v) {
      if (!Number.isFinite(v)) return '--';
      const s = v < 0 ? '-' : '';
      const a = Math.abs(v);
      if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
      if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
      if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
      return `${s}$${a.toFixed(0)}`;
    }

function fmtSigned(v, dec = 2, suf = '') {
      if (!Number.isFinite(v)) return '--';
      return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
    }

function normSym(raw) {
      let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
      return s || 'BTCUSDT';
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
          (0, __eqDeps.showToast)(okMsg, 'success');
        } catch (_) { (0, __eqDeps.showToast)('Não foi possível copiar automaticamente.', 'error'); }
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => (0, __eqDeps.showToast)(okMsg, 'success')).catch(fallback);
      } else fallback();
    }

function setProgress(show, text = '', pct = 0) {
      const wrap = document.getElementById('parseProgressWrap');
      if (!wrap) return;
      wrap.classList.toggle('hidden', !show);
      if (show) {
        document.getElementById('parseProgressText').textContent = text;
        document.getElementById('parseProgressPct').textContent = `${Math.round(pct)}%`;
        document.getElementById('parseProgressBar').style.width = `${Math.min(100, Math.max(0, pct))}%`;
      }
    }

    return { scoreToneText, scoreToneBadge, pillarToneText, signedToneText, lsrTrendToneText, tpsRatioToneText, rsiToneText, showToast, fmtPrice, fmtUsd, fmtSigned, normSym, copyTextSafe, setProgress };
  };
})(window);

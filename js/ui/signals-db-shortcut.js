/**
 * ENCRYPTOS QUANT v5 — Atalho Global para o Banco de Sinais (js/ui/signals-db-shortcut.js)
 * Módulo aditivo IIFE (Zero Build • 100% compatível com Safari iOS).
 * Injeta o botão "🗄️ Sinais DB" no cabeçalho do index.html, chart.html e backtest.html
 * sem reescrever nenhum HTML, exibindo badge ao vivo com a contagem de sinais ativos.
 */
(function () {
  'use strict';

  const BTN_ID = 'eq-btn-signals-db-shortcut';
  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  // Não injeta na própria página signals-db.html
  try {
    if (/signals-db\.html/i.test(window.location.pathname || '')) return;
  } catch (_) {}

  function lsGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function getFirebaseCfg() {
    const fb = lsGet('eq_cloud_sync_cfg_v1', {}) || {};
    return {
      url: String(fb.url || fb.dbUrl || DEFAULT_FB_URL).trim().replace(/\/+$/, ''),
      secret: String(fb.secret || fb.auth || '').trim()
    };
  }

  function createShortcutElement(isCompact) {
    const a = document.createElement('a');
    a.id = BTN_ID;
    a.href = './signals-db.html';
    a.title = 'Abrir Banco de Sinais & Aprendizado';
    a.className = isCompact
      ? 'shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#00ff88] font-mono text-[11px] font-bold transition active:scale-95'
      : 'shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141418] hover:bg-[#232329] border border-[#32323b] text-[#00ff88] font-mono text-[11px] font-bold transition active:scale-95';
    a.style.textDecoration = 'none';
    a.innerHTML = '<span>🗄️ Sinais DB</span><span id="eq-signals-db-badge" style="display:none;padding:0 5px;border-radius:999px;background:rgba(0,255,136,0.16);color:#00ff88;font-size:10px;line-height:16px;">0</span>';
    return a;
  }

  function injectShortcut() {
    if (document.getElementById(BTN_ID)) return true;
    if (document.querySelector('a[href*="signals-db.html"]')) return true;

    // 1. Alvo preferencial no index.html (ao lado do botão ☁️ Nuvem / ⭐ Cofre)
    const cloudBtn = document.getElementById('btn-cloud-sync');
    if (cloudBtn && cloudBtn.parentElement) {
      cloudBtn.parentElement.insertBefore(createShortcutElement(true), cloudBtn.nextSibling);
      return true;
    }

    // 2. Alvo no chart.html / backtest.html (barra de navegação com links entre páginas)
    const navLink = document.querySelector('header a[href*="backtest.html"], header a[href*="chart.html"], header a[href*="index.html"], nav a[href*="backtest.html"], nav a[href*="chart.html"]');
    if (navLink && navLink.parentElement) {
      navLink.parentElement.appendChild(createShortcutElement(false));
      return true;
    }

    // 3. Fallback seguro no primeiro <header>
    const header = document.querySelector('header');
    if (header) {
      const btn = createShortcutElement(false);
      btn.style.marginLeft = '8px';
      header.appendChild(btn);
      return true;
    }

    return false;
  }

  async function refreshActiveBadge() {
    const badge = document.getElementById('eq-signals-db-badge');
    if (!badge) return;
    try {
      const cfg = getFirebaseCfg();
      const authQ = cfg.secret ? `?auth=${encodeURIComponent(cfg.secret)}` : '';
      const res = await fetch(`${cfg.url}/encryptos_v5/telegram_cloud_state/watching.json${authQ}`, { cache: 'no-store' });
      if (!res.ok) return;
      const watching = await res.json();
      const count = watching && typeof watching === 'object' ? Object.keys(watching).length : 0;
      if (count > 0) {
        badge.textContent = String(count);
        badge.style.display = 'inline-block';
      } else {
        badge.style.display = 'none';
      }
    } catch (_) {}
  }

  function boot() {
    try {
      const ok = injectShortcut();
      if (ok) {
        refreshActiveBadge();
        setInterval(refreshActiveBadge, 45000);
      }
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.EncryptosSignalsDbShortcut = {
    VERSION: '1.0.0',
    inject: injectShortcut,
    refreshBadge: refreshActiveBadge
  };
})();

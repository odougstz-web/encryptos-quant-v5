/**
 * ENCRYPTOS QUANT v5 — Cabeçalho Unificado Stealth Carbono + Aba Minimizável de Opções
 * Arquivo: js/ui/unified-header.js (v1.0.0)
 * Padrão IIFE Zero-Build • 100% Compatível com Safari iOS (iPhone) & Desktop
 *
 * O que faz sem quebrar nenhum HTML ou event listener:
 * 1. Aplica no index.html, chart.html e backtest.html o mesmo cabeçalho limpo do signals-db.html
 *    (Badge + Título + Pílula Central de Navegação + Botão "⚙ Opções ▾").
 * 2. Move o <header> original da página para dentro de uma aba/gaveta minimizável logo abaixo,
 *    preservando 100% dos IDs, botões, inputs e listeners já registrados pelos outros módulos.
 * 3. Salva no localStorage (com try/catch) se a aba de opções está aberta ou minimizada por página.
 * 4. Atualiza badge verde ao vivo na aba "Banco de Sinais" com a contagem de posições abertas no Firebase.
 */
(function () {
  'use strict';

  const HEADER_ID = 'eq-unified-header-v1';
  const DRAWER_ID = 'eq-unified-options-drawer-v1';
  const STYLE_ID = 'eq-unified-header-style-v1';
  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  function getPageInfo() {
    let path = '';
    try { path = String(window.location.pathname || '').toLowerCase(); } catch (_) {}
    if (path.includes('signals-db')) {
      return { key: 'signals-db', skip: true };
    }
    if (path.includes('chart')) {
      return {
        key: 'chart',
        badge: 'CH',
        title: 'Supergráfico Pro',
        subtitle: 'Candles 60fps • Heatmap • Wyckoff • IA',
        skip: false
      };
    }
    if (path.includes('backtest')) {
      return {
        key: 'backtest',
        badge: 'BT',
        title: 'Laboratório Backtest',
        subtitle: 'Motor Quant • 70% IS / 30% OOS • Pós-0,15%',
        skip: false
      };
    }
    return {
      key: 'index',
      badge: 'EQ',
      title: 'Terminal Quant v5',
      subtitle: 'Top 10 Ignição • Scanner • Paper Bot',
      skip: false
    };
  }

  const PAGE = getPageInfo();
  if (PAGE.skip) return;

  function lsGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${HEADER_ID} {
        position: sticky;
        top: 0;
        z-index: 45;
        background: rgba(5, 5, 6, 0.94);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border-bottom: 1px solid #232329;
        padding-top: env(safe-area-inset-top);
        font-family: 'Inter', system-ui, -apple-system, sans-serif;
      }
      #${HEADER_ID} .eq-uh-inner {
        max-width: 1440px;
        margin: 0 auto;
        padding: 0 14px;
        min-height: 56px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      #${HEADER_ID} .eq-uh-brand {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      #${HEADER_ID} .eq-uh-badge {
        width: 32px;
        height: 32px;
        border-radius: 8px;
        background: #141418;
        border: 1px solid #32323b;
        color: #ffffff;
        font-family: 'JetBrains Mono', monospace;
        font-weight: 700;
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      #${HEADER_ID} .eq-uh-title {
        font-size: 14px;
        font-weight: 700;
        color: #ffffff;
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${HEADER_ID} .eq-uh-sub {
        font-family: 'JetBrains Mono', monospace;
        font-variant-numeric: tabular-nums;
        font-size: 11px;
        color: #8a8a95;
        line-height: 1.25;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${HEADER_ID} .eq-uh-nav {
        display: flex;
        align-items: center;
        gap: 4px;
        background: #0c0c0e;
        border: 1px solid #232329;
        border-radius: 10px;
        padding: 4px;
        overflow-x: auto;
        scrollbar-width: none;
      }
      #${HEADER_ID} .eq-uh-nav::-webkit-scrollbar { display: none; }
      #${HEADER_ID} .eq-uh-link {
        padding: 6px 12px;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 500;
        color: #8a8a95;
        text-decoration: none;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: background 0.15s ease, color 0.15s ease;
      }
      #${HEADER_ID} .eq-uh-link:hover {
        color: #ffffff;
        background: #141418;
      }
      #${HEADER_ID} .eq-uh-link.is-active {
        background: #ffffff;
        color: #050506;
        font-weight: 700;
      }
      #${HEADER_ID} .eq-uh-live-badge {
        display: none;
        padding: 0 5px;
        border-radius: 999px;
        background: rgba(0, 255, 136, 0.16);
        color: #00ff88;
        font-family: 'JetBrains Mono', monospace;
        font-size: 10px;
        line-height: 16px;
        font-weight: 700;
      }
      #${HEADER_ID} .eq-uh-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      #${HEADER_ID} .eq-uh-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 8px;
        background: #141418;
        border: 1px solid #32323b;
        color: #f4f4f5;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }
      #${HEADER_ID} .eq-uh-toggle:hover {
        background: #232329;
        color: #ffffff;
      }
      #${HEADER_ID} .eq-uh-toggle.is-open {
        background: #00ff88;
        border-color: #00ff88;
        color: #050506;
      }
      #${DRAWER_ID} {
        background: #0c0c0e;
        border-bottom: 1px solid #232329;
        overflow: hidden;
        transition: max-height 0.22s ease, opacity 0.18s ease;
      }
      #${DRAWER_ID}.is-collapsed {
        max-height: 0 !important;
        opacity: 0;
        border-bottom-color: transparent;
        pointer-events: none;
      }
      #${DRAWER_ID}.is-expanded {
        max-height: 520px;
        opacity: 1;
        overflow-y: auto;
      }
      #${DRAWER_ID} .eq-uh-drawer-host > header {
        position: static !important;
        top: auto !important;
        z-index: auto !important;
        background: transparent !important;
        border-bottom: none !important;
        padding-top: 4px !important;
      }
      @media (max-width: 1023px) {
        #${HEADER_ID} .eq-uh-nav { display: none; }
        #${HEADER_ID} .eq-uh-title { font-size: 13px; }
        #${HEADER_ID} .eq-uh-sub { font-size: 10px; }
      }
    `;
    document.head.appendChild(style);
  }

  function findOriginalHeader() {
    const headers = Array.from(document.querySelectorAll('header'));
    for (const h of headers) {
      if (h.id !== HEADER_ID) return h;
    }
    return null;
  }

  function buildUnifiedHeader(hasOriginalHeader) {
    const navItems = [
      { key: 'index', label: 'Terminal', href: './index.html' },
      { key: 'chart', label: 'Gráfico', href: './chart.html' },
      { key: 'backtest', label: 'Backtest', href: './backtest.html' },
      { key: 'signals-db', label: 'Banco de Sinais', href: './signals-db.html', hasBadge: true }
    ];

    const navHtml = navItems.map((item) => {
      const active = item.key === PAGE.key;
      const badgeHtml = item.hasBadge ? '<span id="eq-uh-db-badge" class="eq-uh-live-badge">0</span>' : '';
      if (active) {
        return `<span class="eq-uh-link is-active">${item.label}${badgeHtml}</span>`;
      }
      return `<a href="${item.href}" class="eq-uh-link">${item.label}${badgeHtml}</a>`;
    }).join('');

    const header = document.createElement('header');
    header.id = HEADER_ID;
    header.innerHTML = `
      <div class="eq-uh-inner">
        <div class="eq-uh-brand">
          <div class="eq-uh-badge">${PAGE.badge}</div>
          <div style="min-width:0;">
            <div class="eq-uh-title">${PAGE.title}</div>
            <div id="eq-uh-subtitle" class="eq-uh-sub">${PAGE.subtitle}</div>
          </div>
        </div>
        <nav class="eq-uh-nav" aria-label="Navegação Principal">${navHtml}</nav>
        <div class="eq-uh-actions">
          ${hasOriginalHeader ? '<button id="eq-uh-toggle-btn" type="button" class="eq-uh-toggle" aria-expanded="false"><span>⚙ Opções</span><span id="eq-uh-caret">▾</span></button>' : ''}
        </div>
      </div>
    `;
    return header;
  }

  function syncDynamicSubtitle() {
    const subEl = document.getElementById('eq-uh-subtitle');
    if (!subEl) return;

    // Se estiver no index.html e existir o BTC Mestre no header original, espelha no subtítulo
    const btcPx = document.getElementById('btc-price-pill');
    const btcReg = document.getElementById('btc-regime-pill');
    const easCnt = document.getElementById('eas-count-pill');
    if (btcPx && btcPx.textContent && btcPx.textContent.trim() !== '$--') {
      const regTxt = btcReg ? btcReg.textContent.trim() : '';
      const cntTxt = easCnt ? easCnt.textContent.trim() : '';
      subEl.textContent = `BTC ${btcPx.textContent.trim()}${regTxt ? ' • ' + regTxt : ''}${cntTxt ? ' • Painel ' + cntTxt : ''}`;
    }
  }

  async function refreshDbActiveBadge() {
    const badge = document.getElementById('eq-uh-db-badge');
    if (!badge) return;
    try {
      const fb = lsGet('eq_cloud_sync_cfg_v1', {}) || {};
      const url = String(fb.url || fb.dbUrl || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
      const secret = String(fb.secret || fb.auth || '').trim();
      const authQ = secret ? `?auth=${encodeURIComponent(secret)}` : '';
      const res = await fetch(`${url}/encryptos_v5/telegram_cloud_state/watching.json${authQ}`, { cache: 'no-store' });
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

  function setDrawerOpen(isOpen, persist) {
    const drawer = document.getElementById(DRAWER_ID);
    const btn = document.getElementById('eq-uh-toggle-btn');
    const caret = document.getElementById('eq-uh-caret');
    if (!drawer || !btn) return;

    drawer.classList.toggle('is-expanded', isOpen);
    drawer.classList.toggle('is-collapsed', !isOpen);
    btn.classList.toggle('is-open', isOpen);
    btn.setAttribute('aria-expanded', String(isOpen));
    if (caret) caret.textContent = isOpen ? '▴' : '▾';

    if (persist) {
      lsSet(`eq_uh_drawer_open_${PAGE.key}`, Boolean(isOpen));
    }

    // Dispara resize suave para o Lightweight Charts (chart.html) recalcular altura se aberto/fechado
    setTimeout(() => {
      try { window.dispatchEvent(new Event('resize')); } catch (_) {}
    }, 240);
  }

  function mountUnifiedHeader() {
    if (document.getElementById(HEADER_ID)) return;
    injectStyles();

    const originalHeader = findOriginalHeader();
    const unifiedHeader = buildUnifiedHeader(Boolean(originalHeader));

    // Insere o novo cabeçalho Stealth Carbono no topo do body
    document.body.insertBefore(unifiedHeader, document.body.firstChild);

    if (originalHeader) {
      const drawer = document.createElement('div');
      drawer.id = DRAWER_ID;
      drawer.className = 'is-collapsed';

      const host = document.createElement('div');
      host.className = 'eq-uh-drawer-host';
      // Move o <header> original inteiro (preservando 100% dos IDs e event listeners)
      host.appendChild(originalHeader);
      drawer.appendChild(host);

      unifiedHeader.insertAdjacentElement('afterend', drawer);

      // Restaura estado salvo (padrão: minimizado para manter o visual limpo)
      const savedOpen = Boolean(lsGet(`eq_uh_drawer_open_${PAGE.key}`, false));
      setDrawerOpen(savedOpen, false);

      const toggleBtn = document.getElementById('eq-uh-toggle-btn');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          const currentlyOpen = drawer.classList.contains('is-expanded');
          setDrawerOpen(!currentlyOpen, true);
        });
      }
    }

    // Remove atalho duplicado caso signals-db-shortcut.js também esteja carregado
    const dup = document.getElementById('eq-btn-signals-db-shortcut');
    if (dup) dup.remove();

    syncDynamicSubtitle();
    setInterval(syncDynamicSubtitle, 5000);
    refreshDbActiveBadge();
    setInterval(refreshDbActiveBadge, 45000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUnifiedHeader);
  } else {
    mountUnifiedHeader();
  }

  window.EncryptosUnifiedHeader = {
    VERSION: '1.0.0',
    openOptions: () => setDrawerOpen(true, true),
    closeOptions: () => setDrawerOpen(false, true),
    toggleOptions: () => {
      const d = document.getElementById(DRAWER_ID);
      if (d) setDrawerOpen(!d.classList.contains('is-expanded'), true);
    }
  };
})();

(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartSidebar = function (__eqDeps) {

function renderSignalsSidebar() {
      const box = document.getElementById('side-panel-signals');
      if (!box) return;
      const items = [...__eqDeps.STATE.flipMarkers].reverse();
      box.innerHTML = items.length
        ? items.map((m) => `
            <div class="bg-terminal-950 border border-terminal-800 rounded-xl p-2.5 flex items-center justify-between text-[10.5px]">
              <div>
                <strong class="${m.side === 'LONG' ? 'sem-great' : 'sem-bad'}">${m.side === 'LONG' ? '🚀 IGNIÇÃO' : '🩸 FLUSH'}</strong>
                <span class="text-[#8a8a95] ml-1">${new Date(m.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <div class="text-[10px] text-[#8a8a95] mt-0.5">TPS ${(m.tpsJump || 1).toFixed(1)}x · EXP ${(0, __eqDeps.fmtSigned)(m.exp, 1)} · RSI ${(m.rsi || 50).toFixed(0)}</div>
              </div>
              <strong class="text-white">$${(0, __eqDeps.fmtPrice)(m.price)}</strong>
            </div>
          `).join('')
        : '<div class="text-[#8a8a95] text-[10.5px] text-center py-6">Nenhuma transição brusca detectada nas últimas velas.</div>';
    }

function renderWatchlist() {
      const box = document.getElementById('side-panel-watchlist');
      if (!box) return;
      box.innerHTML = `
        <form id="wl-add-form" class="flex gap-1.5 pb-1">
          <input id="wl-add-inp" type="text" placeholder="Adicionar par (ex: HYPEUSDT)" class="flex-1 bg-terminal-950 border border-terminal-800 rounded-xl px-2.5 py-1.5 text-xs text-white uppercase outline-none select-text" />
          <button type="submit" class="px-3 py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-xs">+</button>
        </form>
        <div class="space-y-1.5">
          ${__eqDeps.STATE.watchlist.map((sym) => `
            <div class="flex items-center justify-between bg-terminal-950 border ${sym === __eqDeps.STATE.symbol ? 'border-white/60' : 'border-terminal-800'} rounded-xl px-3 py-2">
              <button type="button" data-wl-open="${sym}" class="font-bold text-left ${sym === __eqDeps.STATE.symbol ? 'sem-great' : 'text-white hover:underline'}">${sym}</button>
              <button type="button" data-wl-del="${sym}" class="text-[#8a8a95] hover:text-[#ff1e42] text-xs px-1">✕</button>
            </div>
          `).join('')}
        </div>
      `;
      document.getElementById('wl-add-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const inp = document.getElementById('wl-add-inp');
        const s = (0, __eqDeps.normSym)(inp?.value || '');
        if (s && !__eqDeps.STATE.watchlist.includes(s)) {
          __eqDeps.STATE.watchlist.unshift(s);
          (0, __eqDeps.safeLsSet)('eq_tv_watchlist', __eqDeps.STATE.watchlist);
          (0, __eqDeps.renderWatchlist)();
        }
      });
      box.querySelectorAll('[data-wl-open]').forEach((b) => { b.onclick = () => (0, __eqDeps.changeSymbol)(b.getAttribute('data-wl-open')); });
      box.querySelectorAll('[data-wl-del]').forEach((b) => {
        b.onclick = () => {
          const s = b.getAttribute('data-wl-del');
          __eqDeps.STATE.watchlist = __eqDeps.STATE.watchlist.filter((x) => x !== s);
          (0, __eqDeps.safeLsSet)('eq_tv_watchlist', __eqDeps.STATE.watchlist);
          (0, __eqDeps.renderWatchlist)();
        };
      });
    }

function activateSidebarTab(tabName, toggleIfMobile = false) {
      __eqDeps.STATE.activeSideTab = tabName;
      const sb = __eqDeps.DOM.sidebar || document.getElementById('right-sidebar');
      const isDesktop = window.innerWidth >= 1024;

      if (sb) {
        if (isDesktop) {
          __eqDeps.STATE.sidebarDesktopOpen = true;
          sb.classList.remove('lg:hidden');
          sb.classList.add('lg:flex');
        } else {
          const currentlyHidden = sb.classList.contains('hidden');
          if (currentlyHidden) {
            sb.classList.remove('hidden');
            sb.classList.add('flex');
            __eqDeps.DOM.backdrop?.classList.remove('hidden');
          } else if (toggleIfMobile) {
            (0, __eqDeps.closeSidebarPanel)();
          }
        }
      }

      ['ai', 'chat', 'ml', 'walls', 'signals', 'watchlist'].forEach((t) => {
        document.getElementById(`side-panel-${t}`)?.classList.toggle('hidden', t !== tabName);
      });

      document.querySelectorAll('.side-tab-btn').forEach((b) => {
        const on = b.getAttribute('data-side-tab') === tabName;
        b.className = on
          ? 'side-tab-btn shrink-0 px-2.5 py-1 rounded-lg bg-terminal-850 text-white border border-terminal-700 font-bold'
          : 'side-tab-btn shrink-0 px-2 py-1 rounded-lg text-[#8a8a95] hover:text-white border border-transparent';
      });

      document.querySelectorAll('.mob-dock-btn').forEach((b) => {
        const on = b.getAttribute('data-mob-dock') === tabName;
        b.className = on
          ? 'mob-dock-btn flex flex-col items-center justify-center py-1 rounded-xl bg-terminal-850 border border-terminal-700 text-white text-[9.5px] font-bold active:scale-95 transition'
          : 'mob-dock-btn flex flex-col items-center justify-center py-1 rounded-xl bg-terminal-900 border border-terminal-800 text-[#a1a1aa] text-[9.5px] font-semibold active:scale-95 transition';
      });

      if (tabName === 'chat') window.EncryptosChartAIChat?.openChatAndAsk?.();
      if (tabName === 'ml') (0, __eqDeps.renderMlSidebar)();
      if (tabName === 'watchlist') (0, __eqDeps.renderWatchlist)();
      (0, __eqDeps.scheduleChartResize)();
    }

function closeSidebarPanel() {
      const sb = __eqDeps.DOM.sidebar || document.getElementById('right-sidebar');
      if (!sb) return;
      if (window.innerWidth >= 1024) {
        __eqDeps.STATE.sidebarDesktopOpen = false;
        sb.classList.remove('lg:flex');
        sb.classList.add('lg:hidden');
      } else {
        sb.classList.add('hidden');
        sb.classList.remove('flex');
        __eqDeps.DOM.backdrop?.classList.add('hidden');
      }
      (0, __eqDeps.syncSidebarButtonStyle)();
      (0, __eqDeps.scheduleChartResize)();
    }

function toggleSidebarPanel() {
      const sb = __eqDeps.DOM.sidebar || document.getElementById('right-sidebar');
      if (!sb) return;
      if (window.innerWidth >= 1024) {
        __eqDeps.STATE.sidebarDesktopOpen = !__eqDeps.STATE.sidebarDesktopOpen;
        sb.classList.toggle('lg:flex', __eqDeps.STATE.sidebarDesktopOpen);
        sb.classList.toggle('lg:hidden', !__eqDeps.STATE.sidebarDesktopOpen);
      } else {
        const openNow = sb.classList.contains('hidden');
        sb.classList.toggle('hidden', !openNow);
        sb.classList.toggle('flex', openNow);
        __eqDeps.DOM.backdrop?.classList.toggle('hidden', !openNow);
      }
      (0, __eqDeps.syncSidebarButtonStyle)();
      (0, __eqDeps.scheduleChartResize)();
    }

function syncSidebarButtonStyle() {
      const btn = document.getElementById('btn-toggle-sidebar');
      if (!btn) return;
      const isOpen = window.innerWidth >= 1024
        ? __eqDeps.STATE.sidebarDesktopOpen
        : !__eqDeps.DOM.sidebar?.classList.contains('hidden');
      btn.className = isOpen
        ? 'bg-white hover:bg-[#e4e4e7] border border-white font-extrabold text-[#050506] transition'
        : 'bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 font-semibold text-[#8a8a95] hover:text-white transition';
    }

function toggleZenMode() {
      __eqDeps.STATE.zenMode = !__eqDeps.STATE.zenMode;
      document.body.classList.toggle('zen-mode', __eqDeps.STATE.zenMode);
      const btn = document.getElementById('btn-zen-mode');
      if (btn) {
        btn.textContent = __eqDeps.STATE.zenMode ? '⛶ Sair Zen' : '⛶ Zen';
        btn.className = __eqDeps.STATE.zenMode
          ? 'hidden sm:inline-flex bg-white border border-white font-extrabold text-[#050506] transition'
          : 'hidden sm:inline-flex bg-terminal-850 hover:bg-terminal-800 border border-terminal-800 font-bold text-[#8a8a95] hover:text-white transition';
      }
      __eqDeps.DOM.backdrop?.classList.add('hidden');
      (0, __eqDeps.scheduleChartResize)();
    }

    return { renderSignalsSidebar, renderWatchlist, activateSidebarTab, closeSidebarPanel, toggleSidebarPanel, syncSidebarButtonStyle, toggleZenMode };
  };
})(window);

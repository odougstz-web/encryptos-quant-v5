(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalScanner = function (__eqDeps) {

function updateHeaderAndBtcRegime() {
      document.getElementById('snapshotMetaLabel').textContent = `🗄️ ${__eqDeps.state.validAssets.length} moedas (${__eqDeps.state.snapshotSource})`;
      document.getElementById('navCountBadge').textContent = String(__eqDeps.state.validAssets.length);
      document.getElementById('navSelectedSym').textContent = __eqDeps.state.selectedSymbol;
      const chartHref = `./chart.html?symbol=${encodeURIComponent(__eqDeps.state.selectedSymbol)}`;
      document.getElementById('hdrChartProLink').href = chartHref;
      const repBtn = document.getElementById('reportOpenChartBtn');
      if (repBtn) repBtn.href = chartHref;

      const btc = __eqDeps.state.assetMap['BTCUSDT'];
      const priceEl = document.getElementById('btcLivePriceHeader');
      const badgeEl = document.getElementById('btcRegimeBadge');
      const subEl = document.getElementById('btcRegimeSub');

      if (btc) {
        const liveP = __eqDeps.state.wsStats.btcPrice || btc.price;
        priceEl.textContent = '$' + (0, __eqDeps.fmtPrice)(liveP);
        const strongBull = btc.exp5m >= 2.5 && btc.effOiTrend >= 1.2;
        const bull = btc.exp5m >= 0 && btc.effOiTrend >= 0;
        const hardBear = btc.exp5m < -2.5 && btc.effOiTrend < -1.5;
        const bear = btc.exp5m < -0.8 || btc.effOiTrend < -0.8;
        badgeEl.textContent = strongBull ? 'FORTE ALTA' : bull ? 'FAVORÁVEL' : hardBear ? 'FLUSH FORTE' : bear ? 'PRESSÃO' : 'NEUTRO';
        badgeEl.className = `px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold ${
          strongBull ? 'badge-great' : bull ? 'badge-good' : hardBear ? 'badge-bad' : bear ? 'badge-warn' : 'badge-neutral'
        }`;
        subEl.innerHTML = `EXP 5m: <strong class="${(0, __eqDeps.signedToneText)(btc.exp5m, 3, 0.2, -0.3, -2.5)}">${(0, __eqDeps.fmtSigned)(btc.exp5m, 1)}</strong> · OI: <strong class="${(0, __eqDeps.signedToneText)(btc.effOiTrend, 2, 0.2, -0.2, -2)}">${(0, __eqDeps.fmtSigned)(btc.effOiTrend, 1)}</strong> · LSR: <strong class="text-[#d4d4d8]">${btc.lsrCurr ?? '--'}</strong>`;
      } else {
        priceEl.textContent = __eqDeps.state.wsStats.btcPrice ? '$' + (0, __eqDeps.fmtPrice)(__eqDeps.state.wsStats.btcPrice) : '$--';
        badgeEl.textContent = 'LIVE WS';
        badgeEl.className = 'px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold badge-neutral';
        subEl.textContent = 'BTC monitorado via Binance USD-M';
      }
    }

function renderTop10AndHfView() {
      const list = __eqDeps.state.validAssets.filter((a) => !a.isBtc);
      document.getElementById('statHighSyncCount').textContent = String(list.filter((a) => a.ignitionLong >= 68 && !a.isExhausted).length);
      document.getElementById('statHftIgnitionCount').textContent = String(list.filter((a) => a.tpsRatio >= 1.4 || a.maxTrdLvl >= 2).length);
      document.getElementById('statDecoupledCount').textContent = String(list.filter((a) => a.exp5m > 0 && a.expBtc5m > 0).length);
      document.getElementById('statExhaustedCount').textContent = String(list.filter((a) => a.isExhausted).length);

      const topList = [...list]
        .sort((a, b) => __eqDeps.state.topViewMode === 'hf' ? (b.tps1m - a.tps1m) : (b.ignitionLong - a.ignitionLong))
        .slice(0, 10);

      const box = document.getElementById('top10CardsContainer');
      if (box) {
        box.innerHTML = topList.length ? topList.map((a, idx) => {
          const borderCls = a.isExhausted
            ? 'border-[#ff1e42]/45'
            : a.ignitionLong >= 76
              ? 'border-[#00ff88]/55'
              : a.ignitionLong >= 64
                ? 'border-[#22c55e]/35'
                : 'border-terminal-800';
          return `
            <div class="min-w-[272px] sm:min-w-[290px] snap-start bg-terminal-950 border ${borderCls} rounded-2xl p-3 space-y-2.5 font-mono tabular-nums flex flex-col justify-between">
              <div class="flex items-start justify-between gap-2">
                <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="text-left min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="text-[10px] text-[#71717a]">#${idx + 1}</span>
                    <strong class="text-sm text-white hover:underline truncate">${a.symbol}</strong>
                  </div>
                  <div class="flex items-center gap-1.5 mt-0.5 text-[11px]">
                    <span class="text-[#d4d4d8] font-semibold">$${(0, __eqDeps.fmtPrice)(a.price)}</span>
                    <span class="text-[10px] font-bold ${(0, __eqDeps.signedToneText)(a.chg1D, 5, 0.3, -0.3, -4)}">${(0, __eqDeps.fmtSigned)(a.chg1D, 1, '%')}</span>
                  </div>
                </button>
                <span class="px-2 py-1 rounded-xl text-xs font-extrabold shrink-0 ${(0, __eqDeps.scoreToneBadge)(a.ignitionLong, a.isExhausted)}">${a.ignitionLong}</span>
              </div>

              <div class="grid grid-cols-4 gap-1 text-center text-[9.5px]">
                <div class="bg-terminal-900 rounded-lg py-1 px-1 border border-terminal-800"><span class="text-[#71717a] block">OI↑</span><strong class="${(0, __eqDeps.pillarToneText)(a.pillars.p1)}">${a.pillars.p1}</strong></div>
                <div class="bg-terminal-900 rounded-lg py-1 px-1 border border-terminal-800"><span class="text-[#71717a] block">LSR↓</span><strong class="${(0, __eqDeps.pillarToneText)(a.pillars.p2)}">${a.pillars.p2}</strong></div>
                <div class="bg-terminal-900 rounded-lg py-1 px-1 border border-terminal-800"><span class="text-[#71717a] block">TPS</span><strong class="${(0, __eqDeps.pillarToneText)(a.pillars.p3)}">${a.pillars.p3}</strong></div>
                <div class="bg-terminal-900 rounded-lg py-1 px-1 border border-terminal-800"><span class="text-[#71717a] block">BTC</span><strong class="${(0, __eqDeps.pillarToneText)(a.pillars.p4)}">${a.pillars.p4}</strong></div>
              </div>

              <div class="text-[10.5px] text-[#8a8a95] space-y-1 bg-terminal-900/70 rounded-xl p-2 border border-terminal-800/80">
                <div class="flex justify-between">
                  <span>OI: <strong class="${(0, __eqDeps.signedToneText)(a.effOiTrend, 2.5, 0.25, -0.25, -2)}">${(0, __eqDeps.fmtSigned)(a.effOiTrend, 1)}</strong></span>
                  <span>LSR: <strong class="${(0, __eqDeps.lsrTrendToneText)(a.effLsrTrend)}">${a.lsrCurr ?? '--'}</strong></span>
                </div>
                <div class="flex justify-between">
                  <span>TPS: <strong class="${(0, __eqDeps.tpsRatioToneText)(a.tpsRatio)}">${a.tps1m}/s (${a.tpsRatio}x)</strong></span>
                  <span>BTC: <strong class="${(0, __eqDeps.signedToneText)(a.expBtc5m, 4, 0.3, -0.3, -3)}">${(0, __eqDeps.fmtSigned)(a.expBtc5m, 1)}</strong></span>
                </div>
                <div class="flex justify-between border-t border-terminal-800 pt-1 text-[10px]">
                  <span>Liq1: <strong class="sem-good">$${(0, __eqDeps.fmtPrice)(a.surfPlan.liq1)}</strong></span>
                  <span>Surf: <strong class="sem-great">$${(0, __eqDeps.fmtPrice)(a.surfPlan.target)}</strong></span>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-1.5 pt-0.5 text-[10.5px]">
                <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="py-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold active:scale-95 transition">🎯 12 Pts</button>
                <a href="./chart.html?symbol=${a.symbol}" class="py-2 rounded-xl bg-white hover:bg-[#e4e4e7] text-[#050506] font-extrabold text-center active:scale-95 transition">📈 Chart</a>
              </div>
            </div>
          `;
        }).join('') : '<div class="text-xs font-mono text-[#8a8a95] py-4">Cole um JSON do eAssets ou conecte a ☁️ Nuvem para ranquear as moedas.</div>';
      }

      const hfBox = document.getElementById('hfTableContainer');
      if (hfBox) {
        const hfTop = [...__eqDeps.state.validAssets].sort((a, b) => b.tps1m - a.tps1m).slice(0, 8);
        hfBox.innerHTML = hfTop.map((a) => `
          <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="flex items-center justify-between bg-terminal-950 hover:bg-terminal-850 border border-terminal-800 rounded-xl px-3 py-2.5 text-left font-mono text-xs tabular-nums transition active:scale-[0.99]">
            <div class="min-w-0 pr-2">
              <div class="flex items-center gap-1.5">
                <strong class="text-white">${a.symbol}</strong>
                <span class="text-[10.5px] text-[#8a8a95]">$${(0, __eqDeps.fmtPrice)(a.price)}</span>
              </div>
              <div class="text-[10px] text-[#71717a] mt-0.5 truncate">
                OI:<span class="${(0, __eqDeps.signedToneText)(a.effOiTrend, 2.5, 0.25, -0.25, -2)} font-semibold">${(0, __eqDeps.fmtSigned)(a.effOiTrend, 1)}</span> ·
                LSR:<span class="${(0, __eqDeps.lsrTrendToneText)(a.effLsrTrend)} font-semibold">${(0, __eqDeps.fmtSigned)(a.effLsrTrend, 1)}</span> ·
                BTC:<span class="${(0, __eqDeps.signedToneText)(a.expBtc5m, 4, 0.3, -0.3, -3)} font-semibold">${(0, __eqDeps.fmtSigned)(a.expBtc5m, 1)}</span>
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="${(0, __eqDeps.tpsRatioToneText)(a.tpsRatio)} font-extrabold">${a.tps1m}/s <span class="text-[10px]">(${a.tpsRatio}x)</span></div>
              <div class="text-[10px] font-bold ${(0, __eqDeps.scoreToneText)(a.ignitionLong, a.isExhausted)}">Score ${a.ignitionLong}</div>
            </div>
          </button>
        `).join('');
      }
    }

function getFilteredScannerAssets() {
      const q = __eqDeps.state.scannerSearch.trim().toUpperCase();
      let arr = __eqDeps.state.validAssets.filter((a) => {
        if (q && !a.symbol.includes(q)) return false;
        if (__eqDeps.state.scannerFilter === 'ignition') return a.ignitionLong >= 68 && !a.isExhausted;
        if (__eqDeps.state.scannerFilter === 'hf') return a.tpsRatio >= 1.35 || a.maxTrdLvl >= 1;
        if (__eqDeps.state.scannerFilter === 'oiLsr') return a.effOiTrend > 0.2 && a.effLsrTrend < -0.2;
        if (__eqDeps.state.scannerFilter === 'decoupled') return a.exp5m > 0 && a.expBtc5m > 0;
        if (__eqDeps.state.scannerFilter === 'flush') return a.flushShort >= 64;
        return true;
      });

      const sorters = {
        bestSetup: (a, b) => b.bestScore - a.bestScore,
        ignitionLong: (a, b) => b.ignitionLong - a.ignitionLong,
        flushShort: (a, b) => b.flushShort - a.flushShort,
        tps1m: (a, b) => b.tps1m - a.tps1m,
        tpsRatio: (a, b) => b.tpsRatio - a.tpsRatio,
        oiTrend: (a, b) => b.effOiTrend - a.effOiTrend,
        expBtc: (a, b) => b.expBtc5m - a.expBtc5m
      };
      arr.sort(sorters[__eqDeps.state.scannerSort] || sorters.bestSetup);
      return arr;
    }

function renderScannerView() {
      const list = (0, __eqDeps.getFilteredScannerAssets)();
      const totalPages = Math.max(1, Math.ceil(list.length / __eqDeps.PAGE_SIZE));
      __eqDeps.state.scannerPage = Math.min(Math.max(1, __eqDeps.state.scannerPage), totalPages);
      const start = (__eqDeps.state.scannerPage - 1) * __eqDeps.PAGE_SIZE;
      const pageItems = list.slice(start, start + __eqDeps.PAGE_SIZE);

      document.getElementById('scannerPageInfo').textContent = `Página ${__eqDeps.state.scannerPage} de ${totalPages} (${list.length} moedas)`;
      document.getElementById('btnPrevPage').disabled = __eqDeps.state.scannerPage <= 1;
      document.getElementById('btnNextPage').disabled = __eqDeps.state.scannerPage >= totalPages;

      const tbody = document.getElementById('scannerDesktopTbody');
      if (tbody) {
        tbody.innerHTML = pageItems.map((a) => `
          <tr class="hover:bg-terminal-850/75 transition">
            <td class="py-2.5 px-3"><button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="font-bold text-white hover:underline">${a.symbol}</button><div class="text-[10px] text-[#8a8a95]">${a.conclusion}</div></td>
            <td class="py-2.5 px-2.5"><div class="text-white font-semibold">$${(0, __eqDeps.fmtPrice)(a.price)}</div><div class="text-[10px] font-bold ${(0, __eqDeps.signedToneText)(a.chg1D, 5, 0.3, -0.3, -4)}">${(0, __eqDeps.fmtSigned)(a.chg1D, 1, '%')}</div></td>
            <td class="py-2.5 px-2.5 text-[10.5px] font-semibold"><span class="${(0, __eqDeps.pillarToneText)(a.pillars.p1)}">${a.pillars.p1}</span> / <span class="${(0, __eqDeps.pillarToneText)(a.pillars.p2)}">${a.pillars.p2}</span> / <span class="${(0, __eqDeps.pillarToneText)(a.pillars.p3)}">${a.pillars.p3}</span> / <span class="${(0, __eqDeps.pillarToneText)(a.pillars.p4)}">${a.pillars.p4}</span></td>
            <td class="py-2.5 px-2.5"><span class="${(0, __eqDeps.signedToneText)(a.exp5m, 5, 0.3, -0.3, -4)}">${(0, __eqDeps.fmtSigned)(a.exp5m, 1)}</span> / <strong class="${(0, __eqDeps.signedToneText)(a.expBtc5m, 4, 0.3, -0.3, -3)}">${(0, __eqDeps.fmtSigned)(a.expBtc5m, 1)}</strong></td>
            <td class="py-2.5 px-2.5"><div class="font-semibold ${(0, __eqDeps.signedToneText)(a.effOiTrend, 2.5, 0.25, -0.25, -2)}">OI ${(0, __eqDeps.fmtSigned)(a.effOiTrend, 1)}</div><div class="text-[10px] ${(0, __eqDeps.lsrTrendToneText)(a.effLsrTrend)}">LSR ${a.lsrCurr ?? '--'} (${(0, __eqDeps.fmtSigned)(a.effLsrTrend, 1)})</div></td>
            <td class="py-2.5 px-2.5"><strong class="${(0, __eqDeps.tpsRatioToneText)(a.tpsRatio)}">${a.tps1m}/s</strong> <span class="text-[10px] text-[#8a8a95]">(${a.tpsRatio}x)</span></td>
            <td class="py-2.5 px-2.5 font-semibold ${(0, __eqDeps.rsiToneText)(a.rsi5m)}">${a.rsi5m.toFixed(0)} / ${a.rsi15m.toFixed(0)}</td>
            <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
              <strong class="px-2 py-0.5 rounded-lg ${(0, __eqDeps.scoreToneBadge)(a.ignitionLong, a.isExhausted)}">${a.ignitionLong}</strong>
              <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white text-[10px]">12 Pts</button>
              <a href="./chart.html?symbol=${a.symbol}" class="inline-block px-2 py-1 rounded-lg bg-white text-[#050506] font-bold text-[10px]">Chart</a>
            </td>
          </tr>
        `).join('');
      }

      const mob = document.getElementById('scannerMobileCards');
      if (mob) {
        mob.innerHTML = pageItems.map((a) => `
          <div class="hud-surface rounded-2xl p-3 font-mono text-xs tabular-nums space-y-2">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="font-bold text-white text-left">
                ${a.symbol} <span class="text-[#8a8a95] font-normal ml-1">$${(0, __eqDeps.fmtPrice)(a.price)}</span>
                <span class="text-[10px] ml-1 ${(0, __eqDeps.signedToneText)(a.chg1D, 5, 0.3, -0.3, -4)}">${(0, __eqDeps.fmtSigned)(a.chg1D, 1, '%')}</span>
              </button>
              <span class="px-2 py-0.5 rounded-lg font-extrabold text-[10.5px] ${(0, __eqDeps.scoreToneBadge)(a.ignitionLong, a.isExhausted)}">${a.ignitionLong}</span>
            </div>
            <div class="grid grid-cols-3 gap-1.5 bg-terminal-950 rounded-xl p-2 border border-terminal-800 text-[10px]">
              <div><span class="text-[#71717a] block">OI / LSR</span><strong class="${(0, __eqDeps.signedToneText)(a.effOiTrend, 2.5, 0.25, -0.25, -2)}">${(0, __eqDeps.fmtSigned)(a.effOiTrend, 1)}</strong> · <span class="${(0, __eqDeps.lsrTrendToneText)(a.effLsrTrend)}">${a.lsrCurr ?? '--'}</span></div>
              <div><span class="text-[#71717a] block">TPS 1m</span><strong class="${(0, __eqDeps.tpsRatioToneText)(a.tpsRatio)}">${a.tps1m}/s (${a.tpsRatio}x)</strong></div>
              <div><span class="text-[#71717a] block">BTC / RSI</span><strong class="${(0, __eqDeps.signedToneText)(a.expBtc5m, 4, 0.3, -0.3, -3)}">${(0, __eqDeps.fmtSigned)(a.expBtc5m, 1)}</strong> · <span class="${(0, __eqDeps.rsiToneText)(a.rsi5m)}">${a.rsi5m.toFixed(0)}</span></div>
            </div>
            <div class="grid grid-cols-2 gap-1.5 text-[11px]">
              <button type="button" onclick="window.appSelectSymbol('${a.symbol}', true)" class="py-2 rounded-xl bg-terminal-850 border border-terminal-700 text-white font-bold">🎯 Analisar</button>
              <a href="./chart.html?symbol=${a.symbol}" class="py-2 rounded-xl bg-white text-[#050506] font-extrabold text-center">📈 Chart</a>
            </div>
          </div>
        `).join('');
      }
    }

function renderReportView() {
      const sel = document.getElementById('reportSymbolSelect');
      if (sel) {
        sel.innerHTML = __eqDeps.state.validAssets.slice(0, 120).map((a) =>
          `<option value="${a.symbol}" ${a.symbol === __eqDeps.state.selectedSymbol ? 'selected' : ''}>${a.symbol} (Score ${a.ignitionLong})</option>`
        ).join('');
      }
      const a = __eqDeps.state.assetMap[__eqDeps.state.selectedSymbol] || __eqDeps.state.validAssets[0];
      if (!a) return;

      const vBadge = document.getElementById('reportVerdictBadge');
      vBadge.textContent = `${a.conclusion} (${a.ignitionLong}/100)`;
      vBadge.className = `px-3 py-1 rounded-xl text-xs font-mono font-extrabold ${(0, __eqDeps.scoreToneBadge)(a.ignitionLong, a.isExhausted)}`;
      document.getElementById('liveSymPrice').textContent = '$' + (0, __eqDeps.fmtPrice)(__eqDeps.state.livePrices[a.symbol] || a.price);
      const fund = __eqDeps.state.liveFundingMap[a.symbol]?.rate ?? a.funding;
      const fundEl = document.getElementById('liveSymFunding');
      fundEl.textContent = fund !== null ? `${(fund * 100).toFixed(4)}%` : '--';
      fundEl.className = `font-bold ${fund === null ? 'sem-neutral' : fund >= 0.00045 ? 'sem-bad' : fund >= 0.00025 ? 'sem-warn' : fund < 0 ? 'sem-great' : 'sem-neutral'}`;

      const p = a.surfPlan;
      document.getElementById('centralQuestionGrid').innerHTML = `
        <div class="bg-terminal-950 border border-terminal-800 rounded-xl p-3 text-xs space-y-1">
          <div class="text-[#a1a1aa] font-bold">1. QUEM ESTÁ POSICIONADO &amp; VULNERÁVEL?</div>
          <p class="text-[#e4e4e7]">OI Trend: <strong class="${(0, __eqDeps.signedToneText)(a.effOiTrend, 2.5, 0.25, -0.25, -2)}">${(0, __eqDeps.fmtSigned)(a.effOiTrend, 2)}</strong> | LSR: <strong class="${(0, __eqDeps.lsrTrendToneText)(a.effLsrTrend)}">${a.lsrCurr ?? '--'}</strong> (${(0, __eqDeps.fmtSigned)(a.effLsrTrend, 2)}). ${a.effOiTrend > 0 && a.effLsrTrend < 0 ? 'Dinheiro institucional entrando enquanto varejo reduz compras (Short Squeeze armando).' : 'Posicionamento misto/cautela com topo.'}</p>
        </div>
        <div class="bg-terminal-950 border border-terminal-800 rounded-xl p-3 text-xs space-y-1">
          <div class="text-[#a1a1aa] font-bold">2. ONDE ESTÁ A LIQUIDEZ &amp; SURF PÓS-ENTRADA?</div>
          <p class="text-[#e4e4e7]">Base: $${(0, __eqDeps.fmtPrice)(p.localLow)} | Topo: $${(0, __eqDeps.fmtPrice)(p.localHigh)} | 🛡️ Liq 1 (25%+BE): <strong class="sem-good">$${(0, __eqDeps.fmtPrice)(p.liq1)}</strong> (${p.rrNet1}R) | 🌊 Surf Máx: <strong class="sem-great">$${(0, __eqDeps.fmtPrice)(p.target)}</strong> (${p.rrNetSurf}R).</p>
        </div>
      `;

      const pts = [
        ['1. ATIVO', `[DADO OBSERVADO] ${a.symbol} a $${(0, __eqDeps.fmtPrice)(a.price)} (1D: ${(0, __eqDeps.fmtSigned)(a.chg1D, 2, '%')}).`],
        ['2. CONTEXTO', `[DADO OBSERVADO] EXP 5m=${(0, __eqDeps.fmtSigned)(a.exp5m, 1)}, EXP_BTC 5m=${(0, __eqDeps.fmtSigned)(a.expBtc5m, 1)}, 1h=${(0, __eqDeps.fmtSigned)(a.expBtc1h, 1)}, RSI 5m=${a.rsi5m.toFixed(1)}, Range Máx=R${a.maxRange}.`],
        ['3. LIQUIDEZ', `[DADO OBSERVADO] Mínima recente em $${(0, __eqDeps.fmtPrice)(p.localLow)} e máxima em $${(0, __eqDeps.fmtPrice)(p.localHigh)}. [INCERTEZA] Validar paredes exatas no Heatmap do Chart Pro.`],
        ['4. POSICIONAMENTO', `[DADO OBSERVADO] OI Trend=${(0, __eqDeps.fmtSigned)(a.effOiTrend, 2)} ${a.deltaOiPct !== null ? `(ΔOI ${(0, __eqDeps.fmtSigned)(a.deltaOiPct, 2)}%)` : ''} | LSR=${a.lsrCurr ?? 'N/D'} (Trend ${(0, __eqDeps.fmtSigned)(a.effLsrTrend, 2)}) | Funding=${fund !== null ? (fund * 100).toFixed(4) + '%' : 'N/D'}.`],
        ['5. ATIVIDADE HFT', `[DADO OBSERVADO] TPS 1m=${a.tps1m}/s (${a.tpsRatio}x basal de ${a.tpsBase}/s) | Trades Level=${a.maxTrdLvl}.`],
        ['6. HIPÓTESE', `[HIPÓTESE] ${a.ignitionLong >= 68 ? 'Transição explosiva no início com entrada de OI, saída do varejo e ignição HFT.' : 'Sem sincronia completa dos 4 pilares ainda; evitar antecipação.'}`],
        ['7. CENÁRIO LONG', `Manter OI↑, LSR↓, EXP & EXP_BTC > 0 e rompimento limpo acima de $${(0, __eqDeps.fmtPrice)(p.entry)} sem pavio de rejeição.`],
        ['8. CENÁRIO SHORT', `Perda de $${(0, __eqDeps.fmtPrice)(p.localLow)} com aceleração de TPS e LSR preso alto (>1.90).`],
        ['9. GATILHO', `[CONFIRMAÇÃO] Entrada ${p.side} em $${(0, __eqDeps.fmtPrice)(p.entry)} somente com fechamento a favor e RSI ≤ 73.`],
        ['10. INVALIDAÇÃO', `Stop técnico obrigatório em $${(0, __eqDeps.fmtPrice)(p.stop)} (STOP_MARKET na corretora).`],
        ['11. RISCO/RETORNO', `Liq 1 (25% + BE): $${(0, __eqDeps.fmtPrice)(p.liq1)} (${p.rrNet1}:1 líq.) | Surf Máx: $${(0, __eqDeps.fmtPrice)(p.target)} (${p.rrNetSurf}:1 líq. pós-0,15%).`],
        ['12. CONCLUSÃO', `${a.conclusion} — Score 4 Pilares: ${a.ignitionLong}/100.`]
      ];

      document.getElementById('twelvePointReportContainer').innerHTML = pts.map(([t, body]) => `
        <div class="bg-terminal-950 border border-terminal-800 rounded-xl p-3 font-mono text-xs">
          <div class="text-[#a1a1aa] font-bold text-[11px] mb-1">${t}</div>
          <p class="text-[#e4e4e7] leading-relaxed">${body}</p>
        </div>
      `).join('');
    }

    return { updateHeaderAndBtcRegime, renderTop10AndHfView, getFilteredScannerAssets, renderScannerView, renderReportView };
  };
})(window);

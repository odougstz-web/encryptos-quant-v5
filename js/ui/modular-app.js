/**
 * MÓDULO 5 — js/ui/modular-app.js
 * Orquestrador Final de Interface (depende de 1, 2, 3 e 4):
 * Conecta eventos, renderiza as 6 Gavetas Wyckoff, Top 10 Pré-Explosão, Layout HF,
 * Scanner Paginado (40/página em desktop e mobile), Canvas HiDPI de Liquidez/Paredes,
 * Funil Top-Down, Relatório de 12 Pontos e Guardião de Risco + Auto-Journal CSV.
 */

import {
  INGEST_STATE,
  subscribeIngest,
  bootIngestBridge,
  bindStandaloneBridgeControls,
  connectActiveSymbolWebSocket,
  fetchLiveOrderbookPack,
  showToast,
  copyTextSafe,
  fmtPrice,
  fmtSigned,
  fmtCompactUsd
} from '../core/ingest-bridge.js';

import { BTC_LIQ_STATE } from '../market/btc-liquidity.js';

import {
  WYCKOFF_DRAWERS,
  DRAWER_META,
  WYCKOFF_STATE,
  runWyckoffMarketScan,
  getRankedOpportunities
} from '../strategy/wyckoff-scanner.js';

import {
  GLOBAL_RISK_ENGINE,
  GLOBAL_JOURNAL,
  ReportBuilder
} from '../strategy/risk-journal.js';

const UI_STATE = {
  activeTab: 'top10',
  radarMode: 'pre_explosion', // 'pre_explosion' | 'drawers' | 'hf' | 'reversals'
  selectedDrawer: WYCKOFF_DRAWERS.BUY_NOW,
  scannerFilter: 'all',
  scannerSort: 'score_wyckoff',
  scannerSearch: '',
  scannerPage: 1,
  pageSize: 40,
  selectedSymbol: 'BCHUSDT',
  liqZoom: 'trigger', // 'trigger' | 'swing' | 'macro'
  currentReportPlainText: ''
};

/* =========================================================================
 * 1. HELPERS VISUAIS DE BADGES & HEADER
 * ========================================================================= */
function rangeBadgeHtml(level, tfLabel = '') {
  const lv = Number.isFinite(level) ? Math.round(level) : 0;
  const prefix = tfLabel ? `${tfLabel}:` : '';
  if (lv >= 5) {
    return `<span class="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-300 border border-rose-500/50 font-bold text-[10px]" title="Compressão Extrema R5 (Vermelho)">${prefix}R5</span>`;
  }
  if (lv === 4) {
    return `<span class="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-300 border border-amber-500/50 font-bold text-[10px]" title="Compressão Intensa R4 (Laranja)">${prefix}R4</span>`;
  }
  if (lv === 3) {
    return `<span class="px-1.5 py-0.5 rounded bg-yellow-500/15 text-yellow-200 border border-yellow-500/30 font-semibold text-[10px]">${prefix}R3</span>`;
  }
  return `<span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 text-[10px]">${prefix}R${Math.max(0, lv)}</span>`;
}

function updateSyncHeaderBadge() {
  const dot = document.getElementById('sync-dot');
  const txt = document.getElementById('sync-badge-text');
  const tag = document.getElementById('snapshot-source-tag');
  const countBadge = document.getElementById('nav-count-badge');

  if (countBadge) countBadge.textContent = String(INGEST_STATE.assets.length);

  if (INGEST_STATE.isDemo) {
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-amber-400 shrink-0 live-dot';
    if (txt) txt.textContent = `DEMO (${INGEST_STATE.assets.length}) • Vincular eAssets`;
    if (tag) {
      tag.textContent = 'MODO DEMO (AGUARDANDO SYNC)';
      tag.className = 'px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30';
    }
  } else {
    const hora = new Date(INGEST_STATE.lastSyncTs).toLocaleTimeString();
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-emerald-400 shrink-0 live-dot';
    if (txt) txt.textContent = `eAssets Sync • ${INGEST_STATE.assets.length} ativos • ${hora}`;
    if (tag) {
      tag.textContent = `LIVE SNAPSHOT • ${INGEST_STATE.assets.length} MOEDAS (${hora})`;
      tag.className = 'px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40';
    }
  }
}

function renderBtcBanner() {
  const btc = INGEST_STATE.assetMap.get('BTCUSDT') || INGEST_STATE.assetMap.get('BTCUSDC');
  const ctx = BTC_LIQ_STATE.btcContext;

  document.getElementById('btc-price').textContent = btc ? `$${fmtPrice(btc.price)}` : '$--';
  const chgEl = document.getElementById('btc-change');
  if (btc && chgEl) {
    chgEl.textContent = fmtSigned(btc.change24h, 2, '%');
    chgEl.className = btc.change24h >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold';
    document.getElementById('btc-range4h').innerHTML = rangeBadgeHtml(btc.rangeLevel['4h']);
    document.getElementById('btc-oi').textContent = `${fmtSigned(btc.oiTrend['5m'], 1)} / ${fmtSigned(btc.oiTrend['4h'], 1)}`;
    document.getElementById('btc-lsr').textContent = `${fmtSigned(btc.lsrTrend['5m'], 1)} / ${fmtSigned(btc.lsrTrend['4h'], 1)}`;
    document.getElementById('btc-tps').textContent = `${btc.tps1m.toFixed(0)}/s`;
    document.getElementById('btc-funding').textContent = btc.fundingRate !== null ? `${(btc.fundingRate * 100).toFixed(4)}%` : '--';
  }

  const pill = document.getElementById('btc-regime-pill');
  if (pill && ctx) {
    pill.textContent = ctx.label;
    if (ctx.tone === 'bull') {
      pill.className = 'px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40';
    } else if (ctx.tone === 'warn') {
      pill.className = 'px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40';
    } else {
      pill.className = 'px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30';
    }
  }
}

/* =========================================================================
 * 2. ABA 1: 6 GAVETAS WYCKOFF, TOP 10 PRÉ-EXPLOSÃO, HF & EXAUSTÃO
 * ========================================================================= */
function renderWyckoffAndTop10Tab() {
  const validAssets = INGEST_STATE.assets.filter((a) => a.valid);
  const buyNowCount = WYCKOFF_STATE.drawers[WYCKOFF_DRAWERS.BUY_NOW].length;
  const sellNowCount = WYCKOFF_STATE.drawers[WYCKOFF_DRAWERS.SELL_NOW].length;
  const hftCount = WYCKOFF_STATE.drawers[WYCKOFF_DRAWERS.HFT_IGNITION].length;
  const intenseRCount = validAssets.filter((a) => a.maxRangeAny >= 4).length;

  // Renderiza as 6 Gavetas Wyckoff clicáveis
  const drawersBar = document.getElementById('wyckoff-drawers-bar');
  if (drawersBar) {
    const order = [
      WYCKOFF_DRAWERS.BUY_NOW,
      WYCKOFF_DRAWERS.SELL_NOW,
      WYCKOFF_DRAWERS.BORDER_ALARM,
      WYCKOFF_DRAWERS.HFT_IGNITION,
      WYCKOFF_DRAWERS.EXHAUSTION_PROFIT,
      WYCKOFF_DRAWERS.FORBIDDEN_NOISE
    ];

    drawersBar.innerHTML = order.map((key) => {
      const meta = DRAWER_META[key];
      const count = WYCKOFF_STATE.drawers[key]?.length || 0;
      const isSelected = UI_STATE.radarMode === 'drawers' && UI_STATE.selectedDrawer === key;
      return `
        <button type="button" data-select-drawer="${key}" class="text-left p-2.5 rounded-xl border transition ${
          isSelected
            ? 'bg-slate-800/90 border-emerald-400 shadow-md shadow-emerald-950/30'
            : 'bg-[#0f172a] hover:bg-slate-900 border-slate-800'
        }">
          <div class="flex items-center justify-between gap-1">
            <span class="text-xs font-bold text-white truncate">${meta.icon} ${meta.title}</span>
            <span class="px-1.5 py-0.2 rounded font-mono text-[11px] font-extrabold ${meta.badgeClass}">${count}</span>
          </div>
          <p class="text-[10px] text-slate-400 mt-0.5 truncate">${meta.subtitle}</p>
        </button>
      `;
    }).join('');
  }

  // Pulso Executivo
  const pulseEl = document.getElementById('market-pulse-cards');
  if (pulseEl) {
    pulseEl.innerHTML = `
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3">
        <span class="text-[11px] text-slate-400 block">Gatilhos Ativos (Comprar / Vender)</span>
        <div class="flex items-baseline justify-between mt-1 font-mono">
          <strong class="text-lg font-extrabold text-emerald-400">${buyNowCount} L <span class="text-slate-600">/</span> <span class="text-rose-400">${sellNowCount} S</span></strong>
          <span class="text-[11px] text-slate-400">de ${validAssets.length} válidos</span>
        </div>
      </div>
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3">
        <span class="text-[11px] text-slate-400 block">Robôs Ligados (Ignição HFT)</span>
        <div class="flex items-baseline justify-between mt-1 font-mono">
          <strong class="text-xl font-extrabold text-cyan-300">${hftCount}</strong>
          <span class="text-[11px] text-slate-400">TPS acelerando</span>
        </div>
      </div>
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3">
        <span class="text-[11px] text-slate-400 block">Compressão R4 Laranja / R5 Vermelho</span>
        <div class="flex items-baseline justify-between mt-1 font-mono">
          <strong class="text-xl font-extrabold text-amber-400">${intenseRCount}</strong>
          <span class="text-[11px] text-slate-400">causa Wyckoff</span>
        </div>
      </div>
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3">
        <span class="text-[11px] text-slate-400 block">Gaveta Exaustão / Reversões</span>
        <div class="flex items-baseline justify-between mt-1 font-mono">
          <strong class="text-xl font-extrabold text-purple-300">${WYCKOFF_STATE.drawers[WYCKOFF_DRAWERS.EXHAUSTION_PROFIT].length}</strong>
          <span class="text-[11px] text-slate-400">clímax S➔L / L➔S</span>
        </div>
      </div>
    `;
  }

  // Lista exibida conforme a lente escolhida
  let listToRender = [];
  if (UI_STATE.radarMode === 'drawers') {
    listToRender = (WYCKOFF_STATE.drawers[UI_STATE.selectedDrawer] || []).slice(0, 12);
  } else {
    listToRender = getRankedOpportunities(UI_STATE.radarMode, 10);
  }

  const grid = document.getElementById('top10-grid');
  if (!grid) return;

  if (listToRender.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-[#0f172a] border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
        Nenhum ativo enquadrado nesta gaveta no snapshot atual. Alterne entre as gavetas acima ou atualize o JSON do eAssets.
      </div>
    `;
    return;
  }

  grid.innerHTML = listToRender.map((a, idx) => {
    const ev = a.evaluation;
    const isShort = ev.bias === 'SHORT' || ev.drawer === WYCKOFF_DRAWERS.SELL_NOW;
    const displayScore = UI_STATE.radarMode === 'hf'
      ? Math.round(a.tps1m)
      : UI_STATE.radarMode === 'pre_explosion'
        ? ev.preExplosionScore
        : (isShort ? ev.scoreShort : ev.scoreLong);

    const scoreLabel = UI_STATE.radarMode === 'hf'
      ? 'TPS 1m'
      : UI_STATE.radarMode === 'pre_explosion'
        ? 'Pré-Exp'
        : (isShort ? 'Short' : 'Wyckoff');

    const scoreBoxClass = isShort
      ? 'text-rose-300 border-rose-500/40 bg-rose-500/15'
      : 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15';

    const dot = (ok) => ok
      ? '<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">✓</span>'
      : '<span class="px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-500 border border-slate-800 text-[10px]">•</span>';

    return `
      <article class="bg-[#0f172a] hover:bg-[#131e36] border border-slate-800 hover:border-slate-600 rounded-2xl p-4 flex flex-col justify-between transition cursor-pointer" data-open-symbol="${a.symbol}">
        <div>
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-mono font-bold text-slate-400">#${idx + 1}</span>
                <h3 class="text-base font-extrabold text-white font-mono">${a.symbol}</h3>
                <span class="px-1.5 py-0.5 rounded text-[10px] font-bold border ${ev.drawerMeta.badgeClass}">${ev.drawerMeta.icon} ${ev.drawerMeta.title}</span>
              </div>
              <p class="text-[11px] text-slate-300 font-medium mt-1 truncate">${ev.setupLabel} • <span class="text-slate-400">Fase ${ev.expansionPhase}/8</span></p>
            </div>
            <div class="px-2.5 py-1 rounded-xl border font-mono text-right shrink-0 ${scoreBoxClass}">
              <span class="text-[9px] uppercase block leading-none opacity-80">${scoreLabel}</span>
              <strong class="text-base font-extrabold">${displayScore}${UI_STATE.radarMode === 'hf' ? '/s' : ''}</strong>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 my-3 p-2.5 rounded-xl bg-[#080f1d] border border-slate-800/80 font-mono text-xs tabular-nums">
            <div>
              <span class="text-[10px] text-slate-400 block font-sans">Preço / 24h</span>
              <strong class="text-white">$${fmtPrice(a.price)}</strong>
              <span class="block text-[10px] ${a.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.change24h, 2, '%')}</span>
            </div>
            <div>
              <span class="text-[10px] text-slate-400 block font-sans">TPS 1m (HF)</span>
              <strong class="text-cyan-300">${a.tps1m.toFixed(1)}/s</strong>
              <span class="block text-[10px] text-slate-400">${a.tpsAccelRatio}x basal (Lv${Math.round(a.tradesLevel['1m'])})</span>
            </div>
            <div>
              <span class="text-[10px] text-slate-400 block font-sans">exp_btc 5m/1h</span>
              <strong class="${a.expBtc['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['5m'], 1)} / ${fmtSigned(a.expBtc['1h'], 1)}</strong>
              <span class="block text-[10px] text-slate-400">4h: ${fmtSigned(a.expBtc['4h'], 1)}</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono text-slate-300 mb-3 px-0.5">
            <span>OI 5m: <strong class="${a.oiTrend['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.oiTrend['5m'], 2)}</strong></span>
            <span>LSR 5m: <strong class="${a.lsrTrend['5m'] <= 0 ? 'text-emerald-400' : 'text-amber-300'}">${a.lsr ? a.lsr.toFixed(2) : '--'} (${fmtSigned(a.lsrTrend['5m'], 1)})</strong></span>
            <span>${rangeBadgeHtml(a.maxRangeAny, 'Rng')}</span>
          </div>
        </div>

        <div class="pt-2.5 border-t border-slate-800 flex items-center justify-between gap-2">
          <div class="flex items-center gap-1" title="6 Pilares Sincronia Encryptos">
            ${dot(ev.pillars.p1)}
            ${dot(ev.pillars.p2)}
            ${dot(ev.pillars.p3)}
            ${dot(ev.pillars.p4)}
            ${dot(ev.pillars.p5)}
            ${dot(ev.pillars.p6)}
            <span class="text-[10px] text-slate-400 font-mono ml-1">${ev.pillars.count}/6</span>
          </div>
          <span class="text-xs font-bold text-emerald-400 hover:underline">12 Pts & Liquidez →</span>
        </div>
      </article>
    `;
  }).join('');
}

/* =========================================================================
 * 3. ABA 2: SCANNER COMPLETO MULTI-ATIVOS (PAGINADO 40/PÁGINA)
 * ========================================================================= */
function getFilteredScannerAssets() {
  const q = UI_STATE.scannerSearch.trim().toUpperCase();
  const list = INGEST_STATE.assets.filter((a) => {
    if (q && !a.symbol.includes(q)) return false;
    const ev = a.evaluation;
    switch (UI_STATE.scannerFilter) {
      case 'buy_now': return ev?.drawer === WYCKOFF_DRAWERS.BUY_NOW;
      case 'sell_now': return ev?.drawer === WYCKOFF_DRAWERS.SELL_NOW;
      case 'hf_ignition': return ev?.drawer === WYCKOFF_DRAWERS.HFT_IGNITION || a.tpsAccelRatio >= 1.5;
      case 'intense_range': return a.maxRangeAny >= 4;
      case 'reversal_zone': return ev?.drawer === WYCKOFF_DRAWERS.EXHAUSTION_PROFIT || ev?.traps?.shortTrapSignal || ev?.traps?.longTrapRisk;
      case 'border_alarm': return ev?.drawer === WYCKOFF_DRAWERS.BORDER_ALARM;
      default: return true;
    }
  });

  list.sort((a, b) => {
    switch (UI_STATE.scannerSort) {
      case 'pre_explosion': return (b.evaluation?.preExplosionScore || 0) - (a.evaluation?.preExplosionScore || 0);
      case 'tps_1m': return b.tps1m - a.tps1m;
      case 'tps_spike': return b.tpsAccelRatio - a.tpsAccelRatio;
      case 'exp_btc_1h': return b.expBtc['1h'] - a.expBtc['1h'];
      case 'oi_trend_5m': return b.oiTrend['5m'] - a.oiTrend['5m'];
      case 'lsr_drop': return a.lsrTrend['5m'] - b.lsrTrend['5m'];
      case 'range_max': return (b.maxRangeAny - a.maxRangeAny) || ((b.evaluation?.compositeScore || 0) - (a.evaluation?.compositeScore || 0));
      case 'score_short': return (b.evaluation?.scoreShort || 0) - (a.evaluation?.scoreShort || 0);
      case 'score_wyckoff':
      default:
        return (b.evaluation?.compositeScore || 0) - (a.evaluation?.compositeScore || 0);
    }
  });

  return list;
}

function renderScanner() {
  const filtered = getFilteredScannerAssets();
  const total = filtered.length;
  const maxPage = Math.max(1, Math.ceil(total / UI_STATE.pageSize));
  if (UI_STATE.scannerPage > maxPage) UI_STATE.scannerPage = maxPage;

  const startIdx = (UI_STATE.scannerPage - 1) * UI_STATE.pageSize;
  const slice = filtered.slice(startIdx, startIdx + UI_STATE.pageSize);

  document.getElementById('scanner-page-info').textContent =
    total === 0 ? 'Nenhum ativo encontrado' : `Mostrando ${startIdx + 1}–${startIdx + slice.length} de ${total} ativos`;
  document.getElementById('btn-prev-page').disabled = UI_STATE.scannerPage <= 1;
  document.getElementById('btn-next-page').disabled = UI_STATE.scannerPage >= maxPage;

  const tbody = document.getElementById('scanner-tbody');
  if (tbody) {
    tbody.innerHTML = slice.map((a) => {
      const ev = a.evaluation;
      return `
        <tr class="hover:bg-slate-800/50 transition cursor-pointer" data-open-symbol="${a.symbol}">
          <td class="py-2.5 px-3">
            <div class="font-bold text-white">${a.symbol}</div>
            <div class="text-[10px] font-sans text-slate-400">${ev.setupLabel} (F${ev.expansionPhase})</div>
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <div class="text-white font-semibold">$${fmtPrice(a.price)}</div>
            <div class="text-[10px] ${a.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.change24h, 2, '%')}</div>
          </td>
          <td class="py-2.5 px-2.5 text-center">
            <div class="font-bold ${ev.scoreLong >= 68 ? 'text-emerald-400' : ev.scoreShort >= 68 ? 'text-rose-400' : 'text-cyan-300'}">L:${ev.scoreLong} / S:${ev.scoreShort}</div>
            <div class="text-[10px] text-slate-400 font-sans">${ev.pillars.count}/6 • PréExp:${ev.preExplosionScore}</div>
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <div class="text-cyan-300 font-bold">${a.tps1m.toFixed(1)}/s</div>
            <div class="text-[10px] text-slate-400">Lv${Math.round(a.tradesLevel['1m'])} • ${a.tpsAccelRatio}x</div>
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <span class="${a.expBtc['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['5m'], 1)}</span> /
            <span class="${a.expBtc['1h'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['1h'], 1)}</span> /
            <span class="${a.expBtc['4h'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['4h'], 1)}</span>
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <div>${a.oiUsd ? fmtCompactUsd(a.oiUsd) : '--'}</div>
            <div class="text-[10px] ${a.oiTrend['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.oiTrend['5m'], 2)} / ${fmtSigned(a.oiTrend['4h'], 1)}</div>
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <div>${a.lsr ? a.lsr.toFixed(2) : '--'}</div>
            <div class="text-[10px] ${a.lsrTrend['5m'] <= 0 ? 'text-emerald-400' : 'text-amber-300'}">${fmtSigned(a.lsrTrend['5m'], 2)}</div>
          </td>
          <td class="py-2.5 px-2.5 text-center space-x-1">
            ${rangeBadgeHtml(a.rangeLevel['15m'], '15m')}
            ${rangeBadgeHtml(a.rangeLevel['1h'], '1h')}
            ${rangeBadgeHtml(a.rangeLevel['4h'], '4h')}
          </td>
          <td class="py-2.5 px-2.5 text-right">
            <div>${Math.round(a.rsi['5m'])} / ${Math.round(a.rsi['1h'])}</div>
            <div class="text-[10px] text-slate-400">${a.fundingRate !== null ? (a.fundingRate * 100).toFixed(4) + '%' : '--'}</div>
          </td>
          <td class="py-2.5 px-3 text-right">
            <span class="px-2 py-0.5 rounded border font-sans font-bold text-[10px] ${ev.drawerMeta.badgeClass}">${ev.drawerMeta.icon} ${ev.drawerMeta.title}</span>
          </td>
        </tr>
      `;
    }).join('');
  }

  const mobileBox = document.getElementById('scanner-mobile-cards');
  if (mobileBox) {
    mobileBox.innerHTML = slice.map((a) => {
      const ev = a.evaluation;
      return `
        <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3 space-y-2 cursor-pointer active:bg-slate-800/60" data-open-symbol="${a.symbol}">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <strong class="text-sm font-mono font-extrabold text-white">${a.symbol}</strong>
              ${rangeBadgeHtml(a.maxRangeAny, 'Rng')}
            </div>
            <span class="px-2 py-0.5 rounded border text-[10px] font-bold ${ev.drawerMeta.badgeClass}">
              ${ev.drawerMeta.icon} ${ev.drawerMeta.title}
            </span>
          </div>
          <div class="grid grid-cols-3 gap-2 text-[11px] font-mono bg-[#080f1d] p-2 rounded-lg border border-slate-800/80">
            <div><span class="text-slate-400 block text-[10px] font-sans">Preço</span>$${fmtPrice(a.price)}</div>
            <div><span class="text-slate-400 block text-[10px] font-sans">TPS 1m</span><span class="text-cyan-300">${a.tps1m.toFixed(1)}/s</span></div>
            <div><span class="text-slate-400 block text-[10px] font-sans">exp_btc 1h</span><span class="${a.expBtc['1h'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['1h'], 1)}</span></div>
          </div>
          <div class="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>OI 5m: <b class="${a.oiTrend['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.oiTrend['5m'], 2)}</b></span>
            <span>LSR 5m: <b class="${a.lsrTrend['5m'] <= 0 ? 'text-emerald-400' : 'text-amber-300'}">${fmtSigned(a.lsrTrend['5m'], 1)}</b></span>
            <span>PréExp: <b class="text-white">${ev.preExplosionScore}</b></span>
          </div>
        </div>
      `;
    }).join('');
  }
}

/* =========================================================================
 * 4. ABA 3: FUNIL TOP-DOWN, CANVAS HIDPI LIQUIDEZ/PAREDES & 12 PONTOS
 * ========================================================================= */
function updateLiveWsBox() {
  const asset = INGEST_STATE.assetMap.get(UI_STATE.selectedSymbol);
  const priceEl = document.getElementById('live-ws-price');
  const tpsEl = document.getElementById('live-ws-tps');
  const cvdEl = document.getElementById('live-ws-cvd');
  if (!priceEl || !tpsEl || !cvdEl) return;

  const shownPrice = INGEST_STATE.wsStats.livePrice ?? (asset ? asset.price : null);
  priceEl.textContent = shownPrice ? `$${fmtPrice(shownPrice)}` : '$--';

  if (INGEST_STATE.wsStats.tradesInWindow.length > 0) {
    const liveTps = (INGEST_STATE.wsStats.tradesInWindow.length / 5).toFixed(1);
    tpsEl.textContent = `${liveTps}/s`;
  } else {
    tpsEl.textContent = asset ? `${asset.tps1m.toFixed(1)}/s` : '--/s';
  }

  const cvd = INGEST_STATE.wsStats.cvdUsd || asset?.liveWs?.cvdUsd || 0;
  cvdEl.textContent = `${cvd >= 0 ? '+' : ''}${fmtCompactUsd(cvd)}`;
  cvdEl.className = `text-sm font-bold ${cvd > 0 ? 'text-emerald-400' : cvd < 0 ? 'text-rose-400' : 'text-slate-300'}`;
}

function drawLiquidityCanvas(asset) {
  const canvas = document.getElementById('liquidity-canvas');
  if (!canvas || !asset || !asset.liquidity) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const W = rect.width;
  const H = rect.height;
  ctx.clearRect(0, 0, W, H);

  const liq = asset.liquidity;
  const series = asset.priceSeries.length >= 2 ? asset.priceSeries : [liq.lowPool, asset.price, liq.highPool];

  let focusPrices = [...series, liq.highPool, liq.lowPool];
  if (UI_STATE.liqZoom === 'swing' || UI_STATE.liqZoom === 'macro') {
    focusPrices.push(liq.macroHighPool, liq.macroLowPool);
  }
  if (UI_STATE.liqZoom === 'macro') {
    for (const w of [...liq.poolsAbove, ...liq.poolsBelow]) {
      if (w?.price) focusPrices.push(w.price);
    }
  }

  let minV = Math.min(...focusPrices);
  let maxV = Math.max(...focusPrices);
  const padV = (maxV - minV) * 0.14 || asset.price * 0.005;
  minV -= padV;
  maxV += padV;

  const padLeft = 14;
  const padRight = 88;
  const padTop = 16;
  const padBot = 22;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBot;

  const yOf = (val) => padTop + ((maxV - val) / (maxV - minV)) * plotH;
  const xOf = (i) => padLeft + (i / Math.max(1, series.length - 1)) * plotW;

  // Grade horizontal
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.35)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const gy = padTop + (g / 4) * plotH;
    ctx.beginPath();
    ctx.moveTo(padLeft, gy);
    ctx.lineTo(W - padRight, gy);
    ctx.stroke();
  }

  // Barras térmicas de ordens (Legend / Binance L2) quando disponíveis
  const allWalls = [...(liq.poolsAbove || []), ...(liq.poolsBelow || [])].filter((w) => w && w.usd > 0);
  if (allWalls.length > 0) {
    const maxUsd = Math.max(...allWalls.map((w) => w.usd));
    for (const wall of allWalls) {
      if (wall.price < minV || wall.price > maxV) continue;
      const wy = yOf(wall.price);
      const barW = Math.max(24, (wall.usd / maxUsd) * (plotW * 0.65));
      const isAsk = wall.price > asset.price;
      ctx.fillStyle = isAsk ? 'rgba(245, 158, 11, 0.18)' : 'rgba(16, 185, 129, 0.18)';
      ctx.fillRect(W - padRight - barW, wy - 4, barW, 8);
    }
  }

  // Piscina Superior (Buy-Stops)
  const yHi = yOf(liq.highPool);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
  ctx.fillRect(padLeft, Math.max(padTop, yHi - 10), plotW, 14);
  ctx.strokeStyle = '#10b981';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(padLeft, yHi);
  ctx.lineTo(W - padRight, yHi);
  ctx.stroke();

  // Piscina Inferior (Sell-Stops)
  const yLo = yOf(liq.lowPool);
  ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
  ctx.fillRect(padLeft, yLo - 4, plotW, 14);
  ctx.strokeStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(padLeft, yLo);
  ctx.lineTo(W - padRight, yLo);
  ctx.stroke();
  ctx.setLineDash([]);

  // Curva de preço 1m
  const grad = ctx.createLinearGradient(0, padTop, 0, H - padBot);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

  ctx.beginPath();
  series.forEach((v, idx) => {
    const x = xOf(idx);
    const y = yOf(v);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.lineTo(xOf(series.length - 1), H - padBot);
  ctx.lineTo(xOf(0), H - padBot);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Rótulos à direita
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#34d399';
  ctx.fillText(`$${fmtPrice(liq.highPool)}`, W - padRight + 6, yHi + 3);

  ctx.fillStyle = '#f87171';
  ctx.fillText(`$${fmtPrice(liq.lowPool)}`, W - padRight + 6, yLo + 3);

  const yCur = yOf(asset.price);
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(xOf(series.length - 1), yCur, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(`$${fmtPrice(asset.price)}`, W - padRight + 6, yCur + 3);
}

function renderAnalysisTab() {
  const picker = document.getElementById('analysis-symbol-picker');
  if (picker) {
    const sortedSyms = [...INGEST_STATE.assets].sort((a, b) => (b.evaluation?.compositeScore || 0) - (a.evaluation?.compositeScore || 0));
    picker.innerHTML = sortedSyms.map((a) =>
      `<option value="${a.symbol}" ${a.symbol === UI_STATE.selectedSymbol ? 'selected' : ''}>${a.symbol} (${a.evaluation?.drawerMeta?.title || 'OK'})</option>`
    ).join('');
  }

  const a = INGEST_STATE.assetMap.get(UI_STATE.selectedSymbol) || INGEST_STATE.assets[0];
  if (!a || !a.evaluation) return;

  const ev = a.evaluation;
  const liq = a.liquidity;

  document.getElementById('nav-active-symbol').textContent = a.symbol;
  document.getElementById('analysis-phase-subtitle').textContent = `${ev.phaseLabel} • ${ev.setupLabel} • Pilares: ${ev.pillars.count}/6`;

  const badge = document.getElementById('analysis-conclusion-badge');
  if (badge) {
    badge.textContent = `${ev.drawerMeta.icon} ${ev.drawerMeta.title}`;
    badge.className = `px-2.5 py-1 rounded-lg text-xs font-extrabold uppercase border ${ev.drawerMeta.badgeClass}`;
  }

  // Funil Top-Down: Macro (1D/4h) -> Ponte (1h) -> Gatilho (15m/5m/1m)
  const funnelEl = document.getElementById('topdown-funnel-strip');
  if (funnelEl) {
    funnelEl.innerHTML = `
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3 text-xs">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">1. Camada Macro (1D / 4h)</span>
        <strong class="text-white text-sm block mt-0.5">${ev.topDown.macroBias}</strong>
        <span class="text-[11px] font-mono text-slate-400">EMA 1D/4h: ${fmtSigned(a.emaTrend['1D'], 0)} / ${fmtSigned(a.emaTrend['4h'], 0)} • OI 4h: ${fmtSigned(a.oiTrend['4h'], 1)}</span>
      </div>
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3 text-xs">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">2. Camada Ponte (1h)</span>
        <strong class="text-cyan-300 text-sm block mt-0.5">${ev.topDown.bridgeBias}</strong>
        <span class="text-[11px] font-mono text-slate-400">exp 1h: ${fmtSigned(a.exp['1h'], 2)} • exp_btc 1h: ${fmtSigned(a.expBtc['1h'], 2)} • Rng 1h: R${Math.round(a.rangeLevel['1h'])}</span>
      </div>
      <div class="bg-[#0f172a] border border-slate-800 rounded-xl p-3 text-xs">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">3. Camada Gatilho (15m / 5m / 1m)</span>
        <strong class="text-emerald-300 text-sm block mt-0.5">${ev.topDown.triggerBias}</strong>
        <span class="text-[11px] font-mono text-slate-400">EMA 15m/5m/1m: ${fmtSigned(a.emaTrend['15m'], 0)} / ${fmtSigned(a.emaTrend['5m'], 0)} / ${fmtSigned(a.emaTrend['1m'], 0)}</span>
      </div>
    `;
  }

  updateLiveWsBox();
  drawLiquidityCanvas(a);

  document.getElementById('deriv-multi-strip').innerHTML = `
    <div><span class="text-slate-400 block font-sans text-[10px]">exp_btc 5m/15m</span><b class="${a.expBtc['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['5m'], 2)} / ${fmtSigned(a.expBtc['15m'], 2)}</b></div>
    <div><span class="text-slate-400 block font-sans text-[10px]">exp_btc 1h/4h</span><b class="${a.expBtc['1h'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.expBtc['1h'], 2)} / ${fmtSigned(a.expBtc['4h'], 2)}</b></div>
    <div><span class="text-slate-400 block font-sans text-[10px]">OI Trend 5m/4h</span><b class="${a.oiTrend['5m'] >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(a.oiTrend['5m'], 2)} / ${fmtSigned(a.oiTrend['4h'], 2)}</b></div>
    <div><span class="text-slate-400 block font-sans text-[10px]">LSR 5m / Trend</span><b class="${a.lsrTrend['5m'] <= 0 ? 'text-emerald-400' : 'text-amber-300'}">${a.lsr ? a.lsr.toFixed(3) : '--'} (${fmtSigned(a.lsrTrend['5m'], 2)})</b></div>
    <div><span class="text-slate-400 block font-sans text-[10px]">Compressão Max</span><b class="text-amber-300">${ev.laws.rangeColorLabel}</b></div>
    <div><span class="text-slate-400 block font-sans text-[10px]">Funding Rate</span><b class="text-cyan-300">${a.fundingRate !== null ? (a.fundingRate * 100).toFixed(4) + '%' : 'Indisponível'}</b></div>
  `;

  document.getElementById('liquidity-levels-box').innerHTML = `
    <div class="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex justify-between items-center">
      <div>
        <span class="text-[10px] font-sans text-emerald-300 block font-bold">LIQUIDEZ SUPERIOR (BUY-STOPS)</span>
        <strong class="text-white text-sm">$${fmtPrice(liq.highPool)}</strong>
      </div>
      <div class="text-right">
        <span class="text-emerald-300 font-bold">+${liq.distHighPct}%</span>
        <span class="block text-[10px] text-slate-400">${liq.poolsAbove[0]?.usd ? fmtCompactUsd(liq.poolsAbove[0].usd) : `${liq.equalHighTouches} toque(s)`}</span>
      </div>
    </div>
    <div class="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex justify-between items-center">
      <div>
        <span class="text-[10px] font-sans text-rose-300 block font-bold">LIQUIDEZ INFERIOR (SELL-STOPS)</span>
        <strong class="text-white text-sm">$${fmtPrice(liq.lowPool)}</strong>
      </div>
      <div class="text-right">
        <span class="text-rose-300 font-bold">-${liq.distLowPct}%</span>
        <span class="block text-[10px] text-slate-400">${liq.poolsBelow[0]?.usd ? fmtCompactUsd(liq.poolsBelow[0].usd) : `${liq.equalLowTouches} toque(s)`}</span>
      </div>
    </div>
    <div class="p-2 rounded-lg bg-[#080f1d] border border-slate-800 space-y-1 text-[11px]">
      <div class="flex justify-between"><span class="text-slate-400 font-sans">Ímã Dominante:</span><strong class="text-cyan-300">${liq.magnetBias}</strong></div>
      <div class="flex justify-between"><span class="text-slate-400 font-sans">Fonte Liquidez:</span><strong class="text-slate-300 font-sans">${liq.source}</strong></div>
    </div>
  `;

  const itemHtml = (ok, title, val) => `
    <div class="flex items-center justify-between py-1 px-2 rounded-lg ${ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-slate-900/70 text-slate-400'}">
      <span>${ok ? '✅' : '⚪'} ${title}</span>
      <span class="font-mono text-[11px] font-semibold">${val}</span>
    </div>
  `;
  document.getElementById('synchrony-checklist').innerHTML = [
    itemHtml(ev.pillars.p1, 'Força Relativa exp_btc', `${fmtSigned(a.expBtc['5m'], 1)} / ${fmtSigned(a.expBtc['1h'], 1)}`),
    itemHtml(ev.pillars.p2, 'Injeção de Open Interest', `5m: ${fmtSigned(a.oiTrend['5m'], 2)}`),
    itemHtml(ev.pillars.p3, 'LSR Caindo (Varejo Saindo)', `5m: ${fmtSigned(a.lsrTrend['5m'], 2)}`),
    itemHtml(ev.pillars.p4, 'Robôs / TPS Acelerando', `${a.tps1m.toFixed(1)}/s (${a.tpsAccelRatio}x)`),
    itemHtml(ev.pillars.p5, 'Lei Causa (Range R3–R5)', `15m:R${Math.round(a.rangeLevel['15m'])} 1h:R${Math.round(a.rangeLevel['1h'])}`),
    itemHtml(ev.pillars.p6, 'RSI Saudável & Funding', `RSI ${Math.round(a.rsi['5m'])}`)
  ].join('');

  // Gera e renderiza o Relatório Obrigatório de 12 Pontos
  const report = ReportBuilder.generate12Points(a, GLOBAL_RISK_ENGINE, GLOBAL_JOURNAL.entries);
  UI_STATE.currentReportPlainText = report.plainText;

  const container = document.getElementById('twelve-points-container');
  if (container) {
    container.innerHTML = report.points.map((item) => `
      <div class="bg-[#080f1d] border border-slate-800/90 rounded-xl p-3 space-y-1">
        <div class="text-[11px] font-extrabold text-cyan-300 tracking-wide">${item.n}</div>
        <div class="text-slate-300 leading-relaxed">${item.html}</div>
      </div>
    `).join('');
  }
}

/* =========================================================================
 * 5. ABA 4: GUARDIÃO DE RISCO, CALCULADORA DE LOTE & AUTO-JOURNAL CSV
 * ========================================================================= */
function loadAssetPresetIntoRisk(symbol, via = 'A', silent = false) {
  const a = INGEST_STATE.assetMap.get(symbol) || INGEST_STATE.assets[0];
  if (!a) return;
  const cap = Number(document.getElementById('risk-capital')?.value || GLOBAL_RISK_ENGINE.startingEquity);
  const plans = GLOBAL_RISK_ENGINE.buildOperationalPlans(a, cap);
  const chosen = via === 'B' ? plans.viaB : plans.viaA;

  document.getElementById('calc-symbol-tag').textContent = a.symbol;
  document.getElementById('risk-side').value = chosen.side;
  document.getElementById('risk-entry').value = chosen.entry;
  document.getElementById('risk-stop').value = chosen.stop;
  document.getElementById('risk-tp1').value = chosen.tp1;
  document.getElementById('risk-tp2').value = chosen.tp2;

  renderRiskCalculator();
  if (!silent) {
    showToast(`${chosen.label} (${a.symbol}) carregado na calculadora.`, 'info');
  }
}

function getCurrentCalcParams() {
  return {
    symbol: UI_STATE.selectedSymbol,
    capital: Number(document.getElementById('risk-capital')?.value || 10000),
    riskPct: Number(document.getElementById('risk-pct')?.value || 0.5),
    side: document.getElementById('risk-side')?.value || 'LONG',
    maxLev: Number(document.getElementById('risk-max-lev')?.value || 3.0),
    entry: Number(document.getElementById('risk-entry')?.value || 0),
    stop: Number(document.getElementById('risk-stop')?.value || 0),
    tp1: Number(document.getElementById('risk-tp1')?.value || 0),
    tp2: Number(document.getElementById('risk-tp2')?.value || 0),
    feePct: Number(document.getElementById('risk-fee')?.value || 0.10),
    slipPct: Number(document.getElementById('risk-slip')?.value || 0.05)
  };
}

function renderRiskGuardBanner() {
  const side = document.getElementById('risk-side')?.value || 'LONG';
  const guard = GLOBAL_RISK_ENGINE.canOpenTrade(side, BTC_LIQ_STATE.btcContext, GLOBAL_JOURNAL.entries);
  const el = document.getElementById('risk-guard-banner');
  if (!el) return;

  const pnlColor = GLOBAL_RISK_ENGINE.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400';
  const badge = guard.allowed
    ? '<span class="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-xs font-extrabold">🛡️ EXECUÇÃO LIBERADA</span>'
    : '<span class="px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-xs font-extrabold">⛔ DISJUNTOR ATIVADO</span>';

  el.innerHTML = `
    <div class="space-y-0.5">
      <div class="flex items-center gap-2">${badge} <span class="text-xs font-semibold text-slate-200">${guard.reason}</span></div>
      <p class="text-[11px] text-slate-400">Travas ativas: Perda máx. diária -1,5% • Máx. 3 trades/turno • Pausa 60m após 2 stops seguidos.</p>
    </div>
    <div class="flex items-center gap-4 font-mono text-xs tabular-nums">
      <div><span class="text-[10px] text-slate-400 block font-sans">PnL Líquido Turno</span><strong class="${pnlColor}">${fmtSigned(GLOBAL_RISK_ENGINE.realizedPnlUsd, 2, ' USD')} (${fmtSigned(guard.ddPct, 2, '%')})</strong></div>
      <div><span class="text-[10px] text-slate-400 block font-sans">Trades Turno</span><strong class="text-white">${GLOBAL_RISK_ENGINE.tradesToday} / 3</strong></div>
      <div><span class="text-[10px] text-slate-400 block font-sans">Stops Seguidos</span><strong class="${GLOBAL_RISK_ENGINE.consecutiveLosses >= 2 ? 'text-rose-400' : 'text-slate-200'}">${GLOBAL_RISK_ENGINE.consecutiveLosses} / 2</strong></div>
    </div>
  `;
}

function renderRiskCalculator() {
  const out = document.getElementById('risk-calc-output');
  if (!out) return;
  const m = GLOBAL_RISK_ENGINE.calculatePosition(getCurrentCalcParams());

  if (!m.valid) {
    out.innerHTML = `<div class="text-rose-400 font-sans text-xs py-2">⚠️ ${m.error}</div>`;
    return;
  }

  const qtyDecimals = m.entry >= 1000 ? 4 : m.entry >= 10 ? 3 : 1;
  out.innerHTML = `
    <div class="flex justify-between items-center pb-2 border-b border-slate-800">
      <span class="text-slate-400 font-sans">Tamanho Exato do Lote (Q):</span>
      <strong class="text-base text-emerald-400 font-extrabold">${m.qty.toFixed(qtyDecimals)} ${m.symbol.replace(/USDT|USDC|PERP$/, '')}</strong>
    </div>
    <div class="flex justify-between">
      <span class="text-slate-400 font-sans">Exposição Nocional:</span>
      <strong class="text-white">$${m.notionalUsd.toFixed(2)} (${m.effectiveLev.toFixed(2)}x banca)</strong>
    </div>
    <div class="flex justify-between">
      <span class="text-slate-400 font-sans">Risco Máx. Líquido (c/ taxas+slip):</span>
      <strong class="text-rose-300">-$${m.actualRiskUsd.toFixed(2)} (${m.technicalStopPct.toFixed(2)}% stop)</strong>
    </div>
    <div class="flex justify-between">
      <span class="text-slate-400 font-sans">Lucro Líquido Alvo 1 / Alvo 2:</span>
      <strong class="text-emerald-300">+$${m.netProfitTp1.toFixed(2)} (${m.rrNetTp1.toFixed(2)}R) / +$${m.netProfitTp2.toFixed(2)} (${m.rrNetTp2.toFixed(2)}R)</strong>
    </div>
    ${m.cappedByLev ? `<div class="text-[11px] text-amber-300 font-sans pt-1">⚠️ Lote ajustado automaticamente pelo teto de alavancagem efetiva.</div>` : ''}
  `;
}

function renderJournal() {
  const badge = document.getElementById('nav-journal-badge');
  if (badge) badge.textContent = String(GLOBAL_JOURNAL.entries.length);

  const stats = GLOBAL_JOURNAL.getSummaryStats();
  const statsBar = document.getElementById('journal-stats-bar');
  if (statsBar) {
    statsBar.innerHTML = `
      <div class="bg-[#080f1d] border border-slate-800 rounded-xl p-2.5">
        <span class="text-[10px] text-slate-400 block">Registros Totais</span>
        <strong class="text-sm font-mono font-extrabold text-white">${stats.total} <span class="text-[10px] text-cyan-300">(${stats.openCount} abertas)</span></strong>
      </div>
      <div class="bg-[#080f1d] border border-slate-800 rounded-xl p-2.5">
        <span class="text-[10px] text-slate-400 block">Taxa de Acerto</span>
        <strong class="text-sm font-mono font-extrabold text-emerald-400">${stats.winRatePct}%</strong>
      </div>
      <div class="bg-[#080f1d] border border-slate-800 rounded-xl p-2.5">
        <span class="text-[10px] text-slate-400 block">Operações Fechadas</span>
        <strong class="text-sm font-mono font-extrabold text-slate-200">${stats.closedCount}</strong>
      </div>
      <div class="bg-[#080f1d] border border-slate-800 rounded-xl p-2.5">
        <span class="text-[10px] text-slate-400 block">PnL Acumulado</span>
        <strong class="text-sm font-mono font-extrabold ${stats.totalNetPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtSigned(stats.totalNetPnlUsd, 2, ' USD')}</strong>
      </div>
    `;
  }

  const listEl = document.getElementById('journal-list');
  if (!listEl) return;

  if (GLOBAL_JOURNAL.entries.length === 0) {
    listEl.innerHTML = `
      <div class="text-center py-10 px-4 rounded-xl bg-[#080f1d] border border-slate-800/80 text-slate-400 text-xs">
        Nenhuma operação registrada ainda. Carregue um ativo na calculadora e toque em <strong>"✍️ Registrar no Diário"</strong> para gravar a assinatura pré-entrada.
      </div>
    `;
    return;
  }

  listEl.innerHTML = GLOBAL_JOURNAL.entries.map((item) => {
    const statusBadge = item.status === 'OPEN'
      ? '<span class="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-bold">EM ABERTO</span>'
      : item.pnlUsd > 0
        ? `<span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">WIN (+$${item.pnlUsd.toFixed(2)})</span>`
        : item.pnlUsd < 0
          ? `<span class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">LOSS (-$${Math.abs(item.pnlUsd).toFixed(2)})</span>`
          : '<span class="px-2 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold">EMPATE ($0)</span>';

    return `
      <div class="bg-[#080f1d] border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 font-mono">
            <strong class="text-white">${item.symbol}</strong>
            <span class="${item.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'} font-bold">${item.side}</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800">${item.wyckoffSetup}</span>
          </div>
          ${statusBadge}
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] text-slate-300">
          <div>Entrada: <b>$${fmtPrice(item.entry)}</b></div>
          <div>Stop: <b class="text-rose-300">$${fmtPrice(item.stop)}</b></div>
          <div>Alvos: <b class="text-emerald-300">$${fmtPrice(item.tp1)} / $${fmtPrice(item.tp2)}</b></div>
          <div>Lote: <b>${item.qty.toFixed(3)}</b> (Risco $${item.riskUsd.toFixed(2)})</div>
        </div>
        <div class="text-[11px] font-mono text-slate-400 bg-slate-900/70 px-2.5 py-1.5 rounded-lg">
          Assinatura: Score=${item.sig.score} | Pilares=${item.sig.pillars}/6 | PréExp=${item.sig.preExp} | exp_btc=${item.sig.expBtc5m}/${item.sig.expBtc1h} | OI_5m=${item.sig.oi5m} | LSR_5m=${item.sig.lsr5m} | TPS=${item.sig.tps}/s
        </div>
        ${item.status === 'OPEN' ? `
          <div class="flex flex-wrap items-center gap-1.5 pt-1">
            <button type="button" data-j-act="tp1" data-j-id="${item.id}" class="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-semibold text-[11px]">✅ Alvo 1 (+$${item.tp1Usd.toFixed(2)})</button>
            <button type="button" data-j-act="tp2" data-j-id="${item.id}" class="px-2.5 py-1 rounded bg-emerald-500/30 hover:bg-emerald-500/40 text-emerald-200 font-bold text-[11px]">🚀 Alvo 2 (+$${item.tp2Usd.toFixed(2)})</button>
            <button type="button" data-j-act="be" data-j-id="${item.id}" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-[11px]">⚖️ 0x0</button>
            <button type="button" data-j-act="loss" data-j-id="${item.id}" class="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold text-[11px]">🛑 Stop (-$${item.riskUsd.toFixed(2)})</button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function renderRiskTab() {
  renderRiskGuardBanner();
  renderRiskCalculator();
  renderJournal();
}

/* =========================================================================
 * 6. NAVEGAÇÃO, ORQUESTRAÇÃO E BOOTSTRAP GLOBAL
 * ========================================================================= */
function switchTab(tabName) {
  UI_STATE.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });

  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    const isTarget = btn.getAttribute('data-tab') === tabName;
    const isMobile = Boolean(btn.closest('nav.md\\:hidden'));
    if (isMobile) {
      btn.className = isTarget
        ? 'nav-tab-btn py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-emerald-400 bg-emerald-500/10'
        : 'nav-tab-btn py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-slate-400';
    } else {
      btn.className = isTarget
        ? 'nav-tab-btn px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
        : 'nav-tab-btn px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 text-slate-400 hover:text-white border border-transparent';
    }
  });

  if (tabName === 'analysis') {
    renderAnalysisTab();
    setTimeout(() => drawLiquidityCanvas(INGEST_STATE.assetMap.get(UI_STATE.selectedSymbol)), 40);
  } else if (tabName === 'scanner') {
    renderScanner();
  } else if (tabName === 'risk') {
    renderRiskTab();
  } else {
    renderWyckoffAndTop10Tab();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectAndOpenSymbol(symbol) {
  if (!symbol || !INGEST_STATE.assetMap.has(symbol)) return;
  UI_STATE.selectedSymbol = symbol;
  connectActiveSymbolWebSocket(symbol);
  loadAssetPresetIntoRisk(symbol, 'A', true);
  switchTab('analysis');
}

function renderAllViews() {
  updateSyncHeaderBadge();
  renderBtcBanner();
  renderWyckoffAndTop10Tab();
  renderScanner();
  renderAnalysisTab();
  renderRiskTab();
}

function bindAppEvents() {
  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  document.addEventListener('click', (ev) => {
    const drawerBtn = ev.target.closest('[data-select-drawer]');
    if (drawerBtn) {
      UI_STATE.radarMode = 'drawers';
      UI_STATE.selectedDrawer = drawerBtn.getAttribute('data-select-drawer');
      document.querySelectorAll('.radar-mode-btn').forEach((b) => {
        const active = b.getAttribute('data-radar-mode') === 'drawers';
        b.className = active
          ? 'radar-mode-btn px-3 py-1.5 rounded-lg text-xs font-bold transition bg-emerald-500 text-slate-950 shadow'
          : 'radar-mode-btn px-3 py-1.5 rounded-lg text-xs font-bold transition text-slate-300 hover:text-white';
      });
      renderWyckoffAndTop10Tab();
      return;
    }

    const openSymEl = ev.target.closest('[data-open-symbol]');
    if (openSymEl) {
      selectAndOpenSymbol(openSymEl.getAttribute('data-open-symbol'));
      return;
    }

    const jBtn = ev.target.closest('[data-j-act]');
    if (jBtn) {
      const resolved = GLOBAL_JOURNAL.resolveTrade(jBtn.getAttribute('data-j-id'), jBtn.getAttribute('data-j-act'));
      if (resolved) {
        GLOBAL_RISK_ENGINE.registerClosedTrade(resolved.pnlUsd);
        renderRiskTab();
      }
    }
  });

  document.getElementById('btc-banner-select')?.addEventListener('click', () => selectAndOpenSymbol('BTCUSDT'));

  document.querySelectorAll('.radar-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      UI_STATE.radarMode = btn.getAttribute('data-radar-mode');
      document.querySelectorAll('.radar-mode-btn').forEach((b) => {
        const active = b === btn;
        b.className = active
          ? 'radar-mode-btn px-3 py-1.5 rounded-lg text-xs font-bold transition bg-emerald-500 text-slate-950 shadow'
          : 'radar-mode-btn px-3 py-1.5 rounded-lg text-xs font-bold transition text-slate-300 hover:text-white';
      });
      renderWyckoffAndTop10Tab();
    });
  });

  document.getElementById('scanner-search')?.addEventListener('input', (ev) => {
    UI_STATE.scannerSearch = ev.target.value;
    UI_STATE.scannerPage = 1;
    renderScanner();
  });

  document.getElementById('scanner-sort')?.addEventListener('change', (ev) => {
    UI_STATE.scannerSort = ev.target.value;
    UI_STATE.scannerPage = 1;
    renderScanner();
  });

  document.querySelectorAll('.scanner-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      UI_STATE.scannerFilter = chip.getAttribute('data-filter');
      UI_STATE.scannerPage = 1;
      document.querySelectorAll('.scanner-chip').forEach((c) => {
        c.className = c === chip
          ? 'scanner-chip px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0'
          : 'scanner-chip px-3 py-1 rounded-full text-xs font-semibold bg-slate-900 text-slate-300 border border-slate-700 shrink-0';
      });
      renderScanner();
    });
  });

  document.getElementById('btn-prev-page')?.addEventListener('click', () => {
    if (UI_STATE.scannerPage > 1) { UI_STATE.scannerPage--; renderScanner(); }
  });
  document.getElementById('btn-next-page')?.addEventListener('click', () => {
    UI_STATE.scannerPage++;
    renderScanner();
  });

  document.getElementById('analysis-symbol-picker')?.addEventListener('change', (ev) => {
    UI_STATE.selectedSymbol = ev.target.value;
    connectActiveSymbolWebSocket(UI_STATE.selectedSymbol);
    renderAnalysisTab();
    loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'A', true);
  });

  document.querySelectorAll('.liq-zoom-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      UI_STATE.liqZoom = btn.getAttribute('data-liq-zoom');
      document.querySelectorAll('.liq-zoom-btn').forEach((b) => {
        b.className = b === btn
          ? 'liq-zoom-btn px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300'
          : 'liq-zoom-btn px-2 py-0.5 rounded text-slate-400 hover:text-white';
      });
      drawLiquidityCanvas(INGEST_STATE.assetMap.get(UI_STATE.selectedSymbol));
    });
  });

  document.getElementById('btn-pull-macro-book')?.addEventListener('click', async () => {
    await fetchLiveOrderbookPack(UI_STATE.selectedSymbol);
  });

  document.getElementById('btn-send-to-risk')?.addEventListener('click', () => {
    loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'A', false);
    switchTab('risk');
  });

  document.getElementById('btn-copy-report')?.addEventListener('click', () => {
    if (UI_STATE.currentReportPlainText) {
      copyTextSafe(UI_STATE.currentReportPlainText, `Relatório 12 Pontos (${UI_STATE.selectedSymbol}) copiado!`);
    }
  });

  document.getElementById('btn-preset-via-a')?.addEventListener('click', () => loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'A', false));
  document.getElementById('btn-preset-via-b')?.addEventListener('click', () => loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'B', false));

  ['risk-capital', 'risk-pct', 'risk-side', 'risk-max-lev', 'risk-entry', 'risk-stop', 'risk-tp1', 'risk-tp2', 'risk-fee', 'risk-slip'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      renderRiskGuardBanner();
      renderRiskCalculator();
    });
  });

  document.getElementById('btn-copy-binance-order')?.addEventListener('click', () => {
    const m = GLOBAL_RISK_ENGINE.calculatePosition(getCurrentCalcParams());
    if (!m.valid) return showToast(m.error, 'warn');
    const orderTxt = [
      `⚡ ORDEM QUANT v5 — ${m.symbol} (${m.side})`,
      `Entrada: $${fmtPrice(m.entry)}`,
      `Stop Loss (STOP_MARKET): $${fmtPrice(m.stop)}`,
      `Alvo 1 (Parcial): $${fmtPrice(m.tp1)}`,
      `Alvo 2 (Expansão): $${fmtPrice(m.tp2)}`,
      `Quantidade Exata: ${m.qty.toFixed(4)}`,
      `Nocional: $${m.notionalUsd.toFixed(2)} (${m.effectiveLev.toFixed(2)}x)`,
      `Risco Máx. Líquido: -$${m.actualRiskUsd.toFixed(2)}`
    ].join('\n');
    copyTextSafe(orderTxt, 'Ficha de ordem copiada p/ App Binance!');
  });

  document.getElementById('btn-record-trade')?.addEventListener('click', () => {
    const params = getCurrentCalcParams();
    const guard = GLOBAL_RISK_ENGINE.canOpenTrade(params.side, BTC_LIQ_STATE.btcContext, GLOBAL_JOURNAL.entries);
    if (!guard.allowed) return showToast(guard.reason, 'error');

    const m = GLOBAL_RISK_ENGINE.calculatePosition(params);
    if (!m.valid) return showToast(m.error, 'warn');

    const asset = INGEST_STATE.assetMap.get(m.symbol);
    GLOBAL_JOURNAL.recordTrade(asset, m);
    GLOBAL_RISK_ENGINE.registerOpenedTrade(m.capital);
    renderRiskTab();
    showToast(`Ordem ${m.symbol} (${m.side}) gravada no Auto-Journal!`, 'success');
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    if (GLOBAL_JOURNAL.entries.length === 0) return showToast('Diário vazio para exportar.', 'warn');
    const csv = GLOBAL_JOURNAL.toCsvString();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `encryptos_v5_diario_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('CSV do Diário exportado!', 'success');
  });

  document.getElementById('btn-reset-day')?.addEventListener('click', () => {
    const cap = Number(document.getElementById('risk-capital')?.value || 10000);
    GLOBAL_RISK_ENGINE.resetTurn(cap);
    renderRiskTab();
    showToast('Contadores do turno operacional zerados.', 'info');
  });

  window.addEventListener('resize', () => {
    if (UI_STATE.activeTab === 'analysis') {
      drawLiquidityCanvas(INGEST_STATE.assetMap.get(UI_STATE.selectedSymbol));
    }
  });
}

export async function bootApp() {
  const capInput = document.getElementById('risk-capital');
  if (capInput && GLOBAL_RISK_ENGINE.startingEquity > 0) {
    capInput.value = GLOBAL_RISK_ENGINE.startingEquity;
  }

  bindStandaloneBridgeControls();
  bindAppEvents();

  subscribeIngest('data', () => {
    runWyckoffMarketScan();
    if (!INGEST_STATE.assetMap.has(UI_STATE.selectedSymbol) && INGEST_STATE.assets.length > 0) {
      const best = getRankedOpportunities('pre_explosion', 1)[0] || INGEST_STATE.assets[0];
      UI_STATE.selectedSymbol = best.symbol;
    }
    loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'A', true);
    renderAllViews();
  });

  subscribeIngest('funding', () => {
    runWyckoffMarketScan();
    renderBtcBanner();
    if (UI_STATE.activeTab === 'scanner') renderScanner();
    if (UI_STATE.activeTab === 'analysis') renderAnalysisTab();
  });

  subscribeIngest('ws', () => {
    if (UI_STATE.activeTab === 'analysis') updateLiveWsBox();
  });

  await bootIngestBridge();
  runWyckoffMarketScan();
  loadAssetPresetIntoRisk(UI_STATE.selectedSymbol, 'A', true);
  renderAllViews();
  connectActiveSymbolWebSocket(UI_STATE.selectedSymbol);
}

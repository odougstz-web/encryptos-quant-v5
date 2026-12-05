/**
 * WYCKOFF TRADINGVIEW CHART — js/wyckoff-chart.js (100% Independente / Zero Imports)
 * Funciona em qualquer versão do index.html (v4 ou v5) sem precisar de type="module".
 * Inclui:
 * - Gráfico interativo estilo TradingView (zoom horizontal/vertical, pinça iOS, arraste livre)
 * - Liquidez Multi-Corretoras (Binance Perp 1000 + Binance Spot 5000 + Bybit + OKX até ±45%)
 * - Estratégias Wyckoff plotadas (SPRING, UTAD, SOS, SOW, Pavios de Absorção e Caixa AR/SC)
 * - Botões ON/OFF independentes para Liquidez e Wyckoff + Busca Dinâmica de qualquer moeda
 */
(function () {
  'use strict';

  if (window.__WYCKOFF_TV_STANDALONE_LOADED__) return;
  window.__WYCKOFF_TV_STANDALONE_LOADED__ = true;

  const STATE = {
    symbol: '',
    tf: '15m',
    minWallUsd: 0,
    showWyckoff: true,
    showLiquidity: true,
    collapsed: false,
    chart: null,
    candleSeries: null,
    volumeSeries: null,
    liqLines: [],
    wyckoffLines: [],
    candles: [],
    walls: [],
    ws: null
  };

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
    return '$' + v.toFixed(0);
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function getActiveTerminalSymbol() {
    const picker = document.getElementById('analysis-symbol-picker') || document.getElementById('reportSymbolSelect');
    const badge = document.getElementById('nav-active-symbol') || document.getElementById('navSelectedSym');
    const val = (picker && picker.value) || (badge && badge.textContent) || '';
    return normSym(val || 'BTCUSDT');
  }

  async function fetchJsonSafe(url) {
    try {
      const r = await fetch(url);
      return r.ok ? await r.json() : null;
    } catch (_) {
      return null;
    }
  }

  function setStatus(msg, isError) {
    const el = document.getElementById('wtv-status-text');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#fb7185' : '#94a3b8';
  }

  function loadScriptUrl(src) {
    return new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = src;
      sc.async = true;
      sc.onload = () => resolve(Boolean(window.LightweightCharts));
      sc.onerror = () => resolve(false);
      document.head.appendChild(sc);
    });
  }

  async function ensureLightweightCharts() {
    if (window.LightweightCharts) return true;
    const ok1 = await loadScriptUrl('https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
    if (ok1) return true;
    return await loadScriptUrl('https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
  }

  function mountShell() {
    if (document.getElementById('wyckoff-tv-standalone')) return;
    const host = document.querySelector('main') || document.body;

    const section = document.createElement('section');
    section.id = 'wyckoff-tv-standalone';
    section.style.cssText = 'margin:12px auto 18px auto;max-width:1400px;background:#0b1222;border:2px solid rgba(16,185,129,0.6);border-radius:16px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,0.55);color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;';

    section.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <span style="background:rgba(16,185,129,0.2);color:#34d399;border:1px solid rgba(16,185,129,0.5);padding:3px 8px;border-radius:8px;font-family:monospace;font-size:11px;font-weight:800;">
            📐 WYCKOFF TRADINGVIEW ATIVO
          </span>
          <form id="wtv-sym-form" style="display:flex;align-items:center;gap:4px;">
            <input id="wtv-sym-input" type="text" value="${STATE.symbol}" placeholder="Ex: BTC, SOL" style="width:110px;padding:5px 8px;border-radius:8px;background:#060b14;border:1px solid #334155;color:#fff;font-family:monospace;font-size:12px;font-weight:700;text-transform:uppercase;" />
            <button type="submit" style="padding:5px 10px;border-radius:8px;background:#10b981;color:#020617;border:0;font-weight:800;font-size:12px;cursor:pointer;">Ir</button>
          </form>
        </div>

        <button id="wtv-collapse-btn" type="button" style="padding:5px 10px;border-radius:8px;background:#0f172a;color:#cbd5e1;border:1px solid #334155;font-family:monospace;font-size:11px;font-weight:700;cursor:pointer;">
          ▾ Ocultar
        </button>
      </div>

      <div id="wtv-body">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <!-- Timeframes -->
          <div id="wtv-tf-bar" style="display:flex;align-items:center;gap:4px;background:#060b14;padding:4px;border-radius:8px;border:1px solid #1e293b;font-family:monospace;font-size:11px;">
            ${['1m', '5m', '15m', '1h', '4h', '1d'].map((t) => `
              <button type="button" data-wtv-tf="${t}" style="padding:4px 8px;border-radius:6px;border:0;font-weight:800;cursor:pointer;${
                t === STATE.tf ? 'background:#22d3ee;color:#020617;' : 'background:transparent;color:#94a3b8;'
              }">${t.toUpperCase()}</button>
            `).join('')}
          </div>

          <!-- Controles de Indicadores ON/OFF + Filtro + Zoom -->
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;">
            <button id="wtv-btn-wyckoff" type="button" style="padding:5px 10px;border-radius:8px;font-weight:800;cursor:pointer;background:rgba(16,185,129,0.2);color:#34d399;border:1px solid rgba(52,211,153,0.6);">
              📐 Wyckoff: ON
            </button>
            <button id="wtv-btn-liq" type="button" style="padding:5px 10px;border-radius:8px;font-weight:800;cursor:pointer;background:rgba(245,158,11,0.2);color:#fbbf24;border:1px solid rgba(251,191,36,0.6);">
              💧 Liquidez: ON
            </button>
            <select id="wtv-min-wall" style="padding:5px 8px;border-radius:8px;background:#060b14;border:1px solid #334155;color:#fbbf24;font-family:monospace;font-size:11px;">
              <option value="0">Ordens: Todas</option>
              <option value="50000">Ordens &gt; $50K</option>
              <option value="250000">Ordens &gt; $250K</option>
              <option value="1000000">Baleias &gt; $1M</option>
            </select>
            <div style="display:flex;align-items:center;gap:3px;background:#060b14;padding:3px;border-radius:8px;border:1px solid #1e293b;">
              <button id="wtv-zoom-in" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#fff;border:0;font-family:monospace;font-weight:800;cursor:pointer;">+</button>
              <button id="wtv-zoom-out" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#fff;border:0;font-family:monospace;font-weight:800;cursor:pointer;">−</button>
              <button id="wtv-zoom-reset" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#22d3ee;border:0;font-family:monospace;font-weight:800;cursor:pointer;">⤢</button>
            </div>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;font-family:monospace;font-size:11px;margin-bottom:8px;padding:0 2px;">
          <span id="wtv-status-text" style="color:#94a3b8;">Inicializando TradingView...</span>
          <span style="color:#64748b;">Pinça p/ zoom • Arraste o eixo de preço à direita p/ ver paredes distantes</span>
        </div>

        <div id="wtv-canvas-host" style="width:100%;height:440px;border-radius:12px;overflow:hidden;border:1px solid #1e293b;background:#050914;"></div>
      </div>
    `;

    host.prepend(section);
  }

  function initChartInstance() {
    const mountEl = document.getElementById('wtv-canvas-host');
    if (!mountEl || !window.LightweightCharts) return false;

    STATE.chart = window.LightweightCharts.createChart(mountEl, {
      width: mountEl.clientWidth || 340,
      height: 440,
      layout: { background: { color: '#050914' }, textColor: '#94a3b8' },
      grid: { vertLines: { color: 'rgba(30,41,59,0.35)' }, horzLines: { color: 'rgba(30,41,59,0.35)' } },
      crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#1e293b', autoScale: true, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: { borderColor: '#1e293b', timeVisible: true, secondsVisible: false, rightOffset: 8 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true }
    });

    STATE.candleSeries = STATE.chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444'
    });

    STATE.volumeSeries = STATE.chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: ''
    });
    STATE.volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        if (STATE.chart && mountEl.clientWidth > 0) {
          STATE.chart.applyOptions({ width: mountEl.clientWidth, height: mountEl.clientHeight });
        }
      }).observe(mountEl);
    }

    return true;
  }

  function bindControls() {
    document.getElementById('wtv-sym-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadSymbol(document.getElementById('wtv-sym-input').value);
    });

    document.getElementById('wtv-collapse-btn').addEventListener('click', (ev) => {
      STATE.collapsed = !STATE.collapsed;
      const body = document.getElementById('wtv-body');
      if (body) body.style.display = STATE.collapsed ? 'none' : '';
      ev.currentTarget.textContent = STATE.collapsed ? '▸ Mostrar' : '▾ Ocultar';
    });

    document.getElementById('wtv-tf-bar').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-wtv-tf]');
      if (!btn) return;
      STATE.tf = btn.getAttribute('data-wtv-tf');
      document.querySelectorAll('[data-wtv-tf]').forEach((b) => {
        b.style.background = b === btn ? '#22d3ee' : 'transparent';
        b.style.color = b === btn ? '#020617' : '#94a3b8';
      });
      loadAllData();
    });

    document.getElementById('wtv-btn-wyckoff').addEventListener('click', (ev) => {
      STATE.showWyckoff = !STATE.showWyckoff;
      const b = ev.currentTarget;
      b.textContent = STATE.showWyckoff ? '📐 Wyckoff: ON' : '📐 Wyckoff: OFF';
      b.style.background = STATE.showWyckoff ? 'rgba(16,185,129,0.2)' : '#0f172a';
      b.style.color = STATE.showWyckoff ? '#34d399' : '#64748b';
      b.style.borderColor = STATE.showWyckoff ? 'rgba(52,211,153,0.6)' : '#1e293b';
      renderWyckoffOverlay();
    });

    document.getElementById('wtv-btn-liq').addEventListener('click', (ev) => {
      STATE.showLiquidity = !STATE.showLiquidity;
      const b = ev.currentTarget;
      b.textContent = STATE.showLiquidity ? '💧 Liquidez: ON' : '💧 Liquidez: OFF';
      b.style.background = STATE.showLiquidity ? 'rgba(245,158,11,0.2)' : '#0f172a';
      b.style.color = STATE.showLiquidity ? '#fbbf24' : '#64748b';
      b.style.borderColor = STATE.showLiquidity ? 'rgba(251,191,36,0.6)' : '#1e293b';
      renderLiquidityOverlay();
    });

    document.getElementById('wtv-min-wall').addEventListener('change', (ev) => {
      STATE.minWallUsd = Number(ev.target.value || 0);
      renderLiquidityOverlay();
    });

    const zoomBy = (factor) => {
      if (!STATE.chart) return;
      const ts = STATE.chart.timeScale();
      const rng = ts.getVisibleLogicalRange();
      if (!rng) return;
      const mid = (rng.from + rng.to) / 2;
      const half = ((rng.to - rng.from) / 2) * factor;
      ts.setVisibleLogicalRange({ from: mid - half, to: mid + half });
    };

    document.getElementById('wtv-zoom-in').addEventListener('click', () => zoomBy(0.65));
    document.getElementById('wtv-zoom-out').addEventListener('click', () => zoomBy(1.45));
    document.getElementById('wtv-zoom-reset').addEventListener('click', () => {
      STATE.chart.timeScale().fitContent();
      STATE.chart.priceScale('right').applyOptions({ autoScale: true });
    });

    // Sincronização automática com cliques no restante do site
    document.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-open-symbol]');
      if (el) {
        setTimeout(() => loadSymbol(el.getAttribute('data-open-symbol')), 90);
      } else if (ev.target.closest('#btc-banner-select')) {
        setTimeout(() => loadSymbol('BTCUSDT'), 90);
      }
    });

    document.addEventListener('change', (ev) => {
      if (ev.target && (ev.target.id === 'analysis-symbol-picker' || ev.target.id === 'reportSymbolSelect')) {
        loadSymbol(ev.target.value);
      }
    });
  }

  async function fetchMultiExchangeLiquidity(sym, refPrice) {
    const base = sym.replace(/(USDT|USDC)$/, '');
    const [binPerp, binSpot, bybit, okx] = await Promise.all([
      fetchJsonSafe('https://fapi.binance.com/fapi/v1/depth?symbol=' + sym + '&limit=1000'),
      fetchJsonSafe('https://api.binance.com/api/v3/depth?symbol=' + sym + '&limit=5000'),
      fetchJsonSafe('https://api.bybit.com/v5/market/orderbook?category=linear&symbol=' + sym + '&limit=200'),
      fetchJsonSafe('https://www.okx.com/api/v5/market/books?instId=' + base + '-USDT-SWAP&sz=400')
    ]);

    const step = refPrice * 0.004;
    const buckets = new Map();
    const minP = refPrice * 0.55;
    const maxP = refPrice * 1.45;

    const ingest = (levels, side, tag) => {
      if (!Array.isArray(levels)) return;
      for (const lv of levels) {
        const p = parseFloat(lv[0]);
        const q = parseFloat(lv[1]);
        if (!Number.isFinite(p) || !Number.isFinite(q) || p < minP || p > maxP) continue;
        const usd = p * q;
        if (usd < 2500) continue;
        const key = side + '|' + Math.round(p / step);
        const cur = buckets.get(key) || { wp: 0, usd: 0, side, tags: new Set() };
        cur.wp += p * usd;
        cur.usd += usd;
        cur.tags.add(tag);
        buckets.set(key, cur);
      }
    };

    if (binPerp) { ingest(binPerp.asks, 'ASK', 'PERP'); ingest(binPerp.bids, 'BID', 'PERP'); }
    if (binSpot) { ingest(binSpot.asks, 'ASK', 'SPOT'); ingest(binSpot.bids, 'BID', 'SPOT'); }
    if (bybit && bybit.result) { ingest(bybit.result.a, 'ASK', 'PERP'); ingest(bybit.result.b, 'BID', 'PERP'); }
    if (okx && okx.data && okx.data[0]) { ingest(okx.data[0].asks, 'ASK', 'PERP'); ingest(okx.data[0].bids, 'BID', 'PERP'); }

    const all = [];
    buckets.forEach((b) => {
      if (b.usd <= 0) return;
      const price = b.wp / b.usd;
      const distPct = ((price - refPrice) / refPrice) * 100;
      const mkt = b.tags.size > 1 ? 'P+S' : Array.from(b.tags)[0];
      all.push({ price, usd: b.usd, side: b.side, distPct, mkt });
    });

    const asks = all.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 12);
    const bids = all.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 12);
    return asks.concat(bids);
  }

  function renderLiquidityOverlay() {
    if (!STATE.candleSeries) return;
    STATE.liqLines.forEach((l) => STATE.candleSeries.removePriceLine(l));
    STATE.liqLines = [];
    if (!STATE.showLiquidity) return;

    const filtered = STATE.walls.filter((w) => w.usd >= STATE.minWallUsd);
    const maxUsd = Math.max.apply(null, filtered.map((w) => w.usd).concat([1]));

    for (const w of filtered) {
      const isMega = w.usd >= maxUsd * 0.55;
      const isAsk = w.side === 'ASK';
      const line = STATE.candleSeries.createPriceLine({
        price: w.price,
        color: isMega ? '#facc15' : (isAsk ? 'rgba(244,63,94,0.85)' : 'rgba(16,185,129,0.85)'),
        lineWidth: isMega ? 2 : 1,
        lineStyle: isMega ? window.LightweightCharts.LineStyle.Solid : window.LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: true,
        title: (isMega ? '🔥 ' : (isAsk ? 'ASK ' : 'BID ')) + fmtUsd(w.usd) + ' [' + w.mkt + '] (' + (w.distPct > 0 ? '+' : '') + w.distPct.toFixed(1) + '%)'
      });
      STATE.liqLines.push(line);
    }
  }

  function renderWyckoffOverlay() {
    if (!STATE.candleSeries) return;
    STATE.wyckoffLines.forEach((l) => STATE.candleSeries.removePriceLine(l));
    STATE.wyckoffLines = [];

    if (!STATE.showWyckoff || STATE.candles.length < 25) {
      STATE.candleSeries.setMarkers([]);
      return;
    }

    const c = STATE.candles;
    const markers = [];

    for (let i = 18; i < c.length; i++) {
      const cur = c[i];
      const prev = c.slice(i - 18, i);
      const localHigh = Math.max.apply(null, prev.map((x) => x.high));
      const localLow = Math.min.apply(null, prev.map((x) => x.low));
      const avgVol = prev.reduce((acc, x) => acc + x.volume, 0) / prev.length;

      const body = Math.abs(cur.close - cur.open) || (cur.high - cur.low) * 0.1;
      const lowerWick = Math.min(cur.open, cur.close) - cur.low;
      const upperWick = cur.high - Math.max(cur.open, cur.close);
      const nearWall = STATE.walls.some((w) => Math.abs(w.price - cur.close) / cur.close <= 0.006);

      if (cur.low < localLow && cur.close > localLow && lowerWick > body * 0.75) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: nearWall ? 'SPRING ★LIQ' : 'SPRING' });
      } else if (cur.high > localHigh && cur.close < localHigh && upperWick > body * 0.75) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#f43f5e', shape: 'arrowDown', text: nearWall ? 'UTAD ★LIQ' : 'UTAD' });
      } else if (cur.close > localHigh && cur.close > cur.open && cur.volume > avgVol * 1.6) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#34d399', shape: 'arrowUp', text: 'SOS' });
      } else if (cur.close < localLow && cur.close < cur.open && cur.volume > avgVol * 1.6) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#fb7185', shape: 'arrowDown', text: 'SOW' });
      } else if (lowerWick > body * 2.2 && cur.close >= cur.open) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#38bdf8', shape: 'circle', text: 'Pavio Compra' });
      } else if (upperWick > body * 2.2 && cur.close <= cur.open) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#f59e0b', shape: 'circle', text: 'Pavio Venda' });
      }
    }

    STATE.candleSeries.setMarkers(markers.slice(-22));

    const boxSlice = c.slice(-48, -3);
    const boxHigh = Math.max.apply(null, boxSlice.map((x) => x.high));
    const boxLow = Math.min.apply(null, boxSlice.map((x) => x.low));

    STATE.wyckoffLines.push(
      STATE.candleSeries.createPriceLine({
        price: boxHigh,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Topo (AR/UT)'
      }),
      STATE.candleSeries.createPriceLine({
        price: boxLow,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Fundo (SC/ST)'
      })
    );
  }

  function connectLiveWs(sym, tf) {
    if (STATE.ws) { try { STATE.ws.close(); } catch (_) {} STATE.ws = null; }
    try {
      const ws = new WebSocket('wss://fstream.binance.com/ws/' + sym.toLowerCase() + '@kline_' + tf);
      STATE.ws = ws;
      ws.onmessage = (ev) => {
        try {
          const k = JSON.parse(ev.data).k;
          if (!k || !STATE.candleSeries) return;
          const bar = {
            time: Math.floor(k.t / 1000),
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c)
          };
          STATE.candleSeries.update(bar);
          if (STATE.volumeSeries) {
            STATE.volumeSeries.update({
              time: bar.time,
              value: parseFloat(k.q) || parseFloat(k.v) * bar.close,
              color: bar.close >= bar.open ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'
            });
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  async function loadAllData() {
    setStatus('⏳ Carregando ' + STATE.symbol + ' (' + STATE.tf.toUpperCase() + ') + Book 4 Corretoras...', false);

    let raw = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/klines?symbol=' + STATE.symbol + '&interval=' + STATE.tf + '&limit=240');
    let isSpotOnly = false;
    if (!Array.isArray(raw) || raw.length < 10) {
      raw = await fetchJsonSafe('https://api.binance.com/api/v3/klines?symbol=' + STATE.symbol + '&interval=' + STATE.tf + '&limit=240');
      isSpotOnly = true;
    }

    if (!Array.isArray(raw) || raw.length < 10) {
      setStatus('⚠️ Par ' + STATE.symbol + ' não encontrado na Binance.', true);
      return;
    }

    STATE.candles = raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4])
    }));

    STATE.candleSeries.setData(STATE.candles);
    STATE.volumeSeries.setData(STATE.candles.map((x) => ({
      time: x.time,
      value: x.volume,
      color: x.close >= x.open ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'
    })));
    STATE.chart.timeScale().fitContent();

    const lastPrice = STATE.candles[STATE.candles.length - 1].close;
    STATE.walls = await fetchMultiExchangeLiquidity(STATE.symbol, lastPrice);

    renderLiquidityOverlay();
    renderWyckoffOverlay();
    if (!isSpotOnly) connectLiveWs(STATE.symbol, STATE.tf);

    setStatus('✅ ' + STATE.symbol + ' (' + STATE.tf.toUpperCase() + ') • ' + STATE.walls.length + ' paredes (Binance Perp+Spot + Bybit + OKX)', false);
  }

  function loadSymbol(rawSym) {
    const target = normSym(rawSym || getActiveTerminalSymbol());
    if (!target) return;
    STATE.symbol = target;
    const inp = document.getElementById('wtv-sym-input');
    if (inp) inp.value = target;
    loadAllData();
  }

  async function start() {
    STATE.symbol = getActiveTerminalSymbol();
    mountShell();
    bindControls();

    const loaded = await ensureLightweightCharts();
    if (!loaded) {
      setStatus('❌ Erro ao baixar biblioteca TradingView. Verifique sua conexão.', true);
      return;
    }

    if (!initChartInstance()) {
      setStatus('❌ Erro ao montar o canvas do gráfico.', true);
      return;
    }

    loadAllData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(start, 250));
  } else {
    setTimeout(start, 250);
  }
})();
/**
 * WYCKOFF TRADINGVIEW CHART — js/wyckoff-chart.js (100% Independente / Zero Imports)
 * Funciona em qualquer versão do index.html (v4 ou v5) sem precisar de type="module".
 * Inclui:
 * - Gráfico interativo estilo TradingView (zoom horizontal/vertical, pinça iOS, arraste livre)
 * - Liquidez Multi-Corretoras (Binance Perp 1000 + Binance Spot 5000 + Bybit + OKX até ±45%)
 * - Estratégias Wyckoff plotadas (SPRING, UTAD, SOS, SOW, Pavios de Absorção e Caixa AR/SC)
 * - Botões ON/OFF independentes para Liquidez e Wyckoff + Busca Dinâmica de qualquer moeda
 */
(function () {
  'use strict';

  if (window.__WYCKOFF_TV_STANDALONE_LOADED__) return;
  window.__WYCKOFF_TV_STANDALONE_LOADED__ = true;

  const STATE = {
    symbol: '',
    tf: '15m',
    minWallUsd: 0,
    showWyckoff: true,
    showLiquidity: true,
    showFlowPanel: true,
    collapsed: false,
    chart: null,
    candleSeries: null,
    volumeSeries: null,
    liqLines: [],
    wyckoffLines: [],
    candles: [],
    walls: [],
    oiSeries: [],
    lsrSeries: [],
    btcHigherLow: false,
    eqhEql: { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 },
    ws: null
  };

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
    return '$' + v.toFixed(0);
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function getActiveTerminalSymbol() {
    const picker = document.getElementById('analysis-symbol-picker') || document.getElementById('reportSymbolSelect');
    const badge = document.getElementById('nav-active-symbol') || document.getElementById('navSelectedSym');
    const val = (picker && picker.value) || (badge && badge.textContent) || '';
    return normSym(val || 'BTCUSDT');
  }

  async function fetchJsonSafe(url) {
    try {
      const r = await fetch(url);
      return r.ok ? await r.json() : null;
    } catch (_) {
      return null;
    }
  }

  function setStatus(msg, isError) {
    const el = document.getElementById('wtv-status-text');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#fb7185' : '#94a3b8';
  }

  function loadScriptUrl(src) {
    return new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = src;
      sc.async = true;
      sc.onload = () => resolve(Boolean(window.LightweightCharts));
      sc.onerror = () => resolve(false);
      document.head.appendChild(sc);
    });
  }

  async function ensureLightweightCharts() {
    if (window.LightweightCharts) return true;
    const ok1 = await loadScriptUrl('https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
    if (ok1) return true;
    return await loadScriptUrl('https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js');
  }

  function mountShell() {
    if (document.getElementById('wyckoff-tv-standalone')) return;
    const host = document.querySelector('main') || document.body;

    const section = document.createElement('section');
    section.id = 'wyckoff-tv-standalone';
    section.style.cssText = 'margin:12px auto 18px auto;max-width:1400px;background:#0b1222;border:2px solid rgba(16,185,129,0.6);border-radius:16px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,0.55);color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;';

    section.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <span style="background:rgba(16,185,129,0.2);color:#34d399;border:1px solid rgba(16,185,129,0.5);padding:3px 8px;border-radius:8px;font-family:monospace;font-size:11px;font-weight:800;">
            📐 WYCKOFF TRADINGVIEW ATIVO
          </span>
          <form id="wtv-sym-form" style="display:flex;align-items:center;gap:4px;">
            <input id="wtv-sym-input" type="text" value="${STATE.symbol}" placeholder="Ex: BTC, SOL" style="width:110px;padding:5px 8px;border-radius:8px;background:#060b14;border:1px solid #334155;color:#fff;font-family:monospace;font-size:12px;font-weight:700;text-transform:uppercase;" />
            <button type="submit" style="padding:5px 10px;border-radius:8px;background:#10b981;color:#020617;border:0;font-weight:800;font-size:12px;cursor:pointer;">Ir</button>
          </form>
          <span id="wtv-btc-strength-badge" style="display:none;padding:3px 8px;border-radius:8px;background:rgba(6,182,212,0.18);color:#67e8f9;border:1px solid rgba(34,211,238,0.5);font-family:monospace;font-size:10px;font-weight:800;">
            🛡️ FUNDO ASCENDENTE VS BTC
          </span>
        </div>

        <button id="wtv-collapse-btn" type="button" style="padding:5px 10px;border-radius:8px;background:#0f172a;color:#cbd5e1;border:1px solid #334155;font-family:monospace;font-size:11px;font-weight:700;cursor:pointer;">
          ▾ Ocultar
        </button>
      </div>

      <div id="wtv-body">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <!-- Timeframes -->
          <div id="wtv-tf-bar" style="display:flex;align-items:center;gap:4px;background:#060b14;padding:4px;border-radius:8px;border:1px solid #1e293b;font-family:monospace;font-size:11px;">
            ${['1m', '5m', '15m', '1h', '4h', '1d'].map((t) => `
              <button type="button" data-wtv-tf="${t}" style="padding:4px 8px;border-radius:6px;border:0;font-weight:800;cursor:pointer;${
                t === STATE.tf ? 'background:#22d3ee;color:#020617;' : 'background:transparent;color:#94a3b8;'
              }">${t.toUpperCase()}</button>
            `).join('')}
          </div>

          <!-- Controles de Indicadores ON/OFF + Filtro + Zoom -->
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;">
            <button id="wtv-btn-wyckoff" type="button" style="padding:5px 10px;border-radius:8px;font-weight:800;cursor:pointer;background:rgba(16,185,129,0.2);color:#34d399;border:1px solid rgba(52,211,153,0.6);">
              📐 Wyckoff: ON
            </button>
            <button id="wtv-btn-liq" type="button" style="padding:5px 10px;border-radius:8px;font-weight:800;cursor:pointer;background:rgba(245,158,11,0.2);color:#fbbf24;border:1px solid rgba(251,191,36,0.6);">
              💧 Liquidez: ON
            </button>
            <button id="wtv-btn-flow" type="button" style="padding:5px 10px;border-radius:8px;font-weight:800;cursor:pointer;background:rgba(56,189,248,0.18);color:#38bdf8;border:1px solid rgba(56,189,248,0.55);">
              📊 Fluxo OI/LSR: ON
            </button>
            <select id="wtv-min-wall" style="padding:5px 8px;border-radius:8px;background:#060b14;border:1px solid #334155;color:#fbbf24;font-family:monospace;font-size:11px;">
              <option value="0">Ordens: Todas</option>
              <option value="50000">Ordens &gt; $50K</option>
              <option value="250000">Ordens &gt; $250K</option>
              <option value="1000000">Baleias &gt; $1M</option>
            </select>
            <div style="display:flex;align-items:center;gap:3px;background:#060b14;padding:3px;border-radius:8px;border:1px solid #1e293b;">
              <button id="wtv-zoom-in" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#fff;border:0;font-family:monospace;font-weight:800;cursor:pointer;">+</button>
              <button id="wtv-zoom-out" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#fff;border:0;font-family:monospace;font-weight:800;cursor:pointer;">−</button>
              <button id="wtv-zoom-reset" type="button" style="padding:3px 8px;border-radius:6px;background:#1e293b;color:#22d3ee;border:0;font-family:monospace;font-weight:800;cursor:pointer;">⤢</button>
            </div>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;font-family:monospace;font-size:11px;margin-bottom:8px;padding:0 2px;">
          <span id="wtv-status-text" style="color:#94a3b8;">Inicializando TradingView...</span>
          <span style="color:#64748b;">Pinça p/ zoom • Arraste o eixo de preço à direita p/ ver paredes distantes</span>
        </div>

        <div id="wtv-canvas-host" style="width:100%;height:440px;border-radius:12px;overflow:hidden;border:1px solid #1e293b;background:#050914;"></div>

        <!-- Painel Empilhado de Fluxo (OI + LSR + Volume/HFT) & Pergunta Central -->
        <div id="wtv-flow-wrap" style="margin-top:10px;background:#060b14;border:1px solid #1e293b;border-radius:12px;padding:10px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;font-family:monospace;font-size:11px;">
            <span id="wtv-flow-readout" style="color:#cbd5e1;font-weight:700;">⏳ Carregando fluxo de derivativos (OI × LSR)...</span>
            <span style="display:flex;align-items:center;gap:10px;font-size:10px;color:#94a3b8;">
              <span><strong style="color:#34d399;">━</strong> OI</span>
              <span><strong style="color:#fb7185;">━</strong> LSR</span>
              <span><strong style="color:#38bdf8;">▮</strong> Atividade/Vol</span>
            </span>
          </div>
          <div style="width:100%;height:110px;position:relative;overflow:hidden;border-radius:8px;background:#030712;border:1px solid rgba(30,41,59,0.8);">
            <canvas id="wtv-flow-canvas" style="display:block;width:100%;height:100%;"></canvas>
          </div>
          <div id="wtv-central-summary" style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(15,23,42,0.85);border:1px solid rgba(51,65,85,0.7);font-family:monospace;font-size:11px;color:#cbd5e1;line-height:1.45;">
            🧠 Microestrutura: aguardando leitura de posicionamento e liquidez...
          </div>
        </div>
      </div>
    `;

    host.prepend(section);
  }

  function initChartInstance() {
    const mountEl = document.getElementById('wtv-canvas-host');
    if (!mountEl || !window.LightweightCharts) return false;

    STATE.chart = window.LightweightCharts.createChart(mountEl, {
      width: mountEl.clientWidth || 340,
      height: 440,
      layout: { background: { color: '#050914' }, textColor: '#94a3b8' },
      grid: { vertLines: { color: 'rgba(30,41,59,0.35)' }, horzLines: { color: 'rgba(30,41,59,0.35)' } },
      crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#1e293b', autoScale: true, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: { borderColor: '#1e293b', timeVisible: true, secondsVisible: false, rightOffset: 8 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true }
    });

    STATE.candleSeries = STATE.chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444'
    });

    STATE.volumeSeries = STATE.chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: ''
    });
    STATE.volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        if (STATE.chart && mountEl.clientWidth > 0) {
          STATE.chart.applyOptions({ width: mountEl.clientWidth, height: mountEl.clientHeight });
        }
      }).observe(mountEl);
    }

    return true;
  }

  function bindControls() {
    document.getElementById('wtv-sym-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadSymbol(document.getElementById('wtv-sym-input').value);
    });

    document.getElementById('wtv-collapse-btn').addEventListener('click', (ev) => {
      STATE.collapsed = !STATE.collapsed;
      const body = document.getElementById('wtv-body');
      if (body) body.style.display = STATE.collapsed ? 'none' : '';
      ev.currentTarget.textContent = STATE.collapsed ? '▸ Mostrar' : '▾ Ocultar';
    });

    document.getElementById('wtv-tf-bar').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-wtv-tf]');
      if (!btn) return;
      STATE.tf = btn.getAttribute('data-wtv-tf');
      document.querySelectorAll('[data-wtv-tf]').forEach((b) => {
        b.style.background = b === btn ? '#22d3ee' : 'transparent';
        b.style.color = b === btn ? '#020617' : '#94a3b8';
      });
      loadAllData();
    });

    document.getElementById('wtv-btn-wyckoff').addEventListener('click', (ev) => {
      STATE.showWyckoff = !STATE.showWyckoff;
      const b = ev.currentTarget;
      b.textContent = STATE.showWyckoff ? '📐 Wyckoff: ON' : '📐 Wyckoff: OFF';
      b.style.background = STATE.showWyckoff ? 'rgba(16,185,129,0.2)' : '#0f172a';
      b.style.color = STATE.showWyckoff ? '#34d399' : '#64748b';
      b.style.borderColor = STATE.showWyckoff ? 'rgba(52,211,153,0.6)' : '#1e293b';
      renderWyckoffOverlay();
    });

    document.getElementById('wtv-btn-liq').addEventListener('click', (ev) => {
      STATE.showLiquidity = !STATE.showLiquidity;
      const b = ev.currentTarget;
      b.textContent = STATE.showLiquidity ? '💧 Liquidez: ON' : '💧 Liquidez: OFF';
      b.style.background = STATE.showLiquidity ? 'rgba(245,158,11,0.2)' : '#0f172a';
      b.style.color = STATE.showLiquidity ? '#fbbf24' : '#64748b';
      b.style.borderColor = STATE.showLiquidity ? 'rgba(251,191,36,0.6)' : '#1e293b';
      renderLiquidityOverlay();
    });

    document.getElementById('wtv-btn-flow').addEventListener('click', (ev) => {
      STATE.showFlowPanel = !STATE.showFlowPanel;
      const b = ev.currentTarget;
      const wrap = document.getElementById('wtv-flow-wrap');
      b.textContent = STATE.showFlowPanel ? '📊 Fluxo OI/LSR: ON' : '📊 Fluxo OI/LSR: OFF';
      b.style.background = STATE.showFlowPanel ? 'rgba(56,189,248,0.18)' : '#0f172a';
      b.style.color = STATE.showFlowPanel ? '#38bdf8' : '#64748b';
      b.style.borderColor = STATE.showFlowPanel ? 'rgba(56,189,248,0.55)' : '#1e293b';
      if (wrap) wrap.style.display = STATE.showFlowPanel ? '' : 'none';
      if (STATE.showFlowPanel) drawFlowPanel();
    });

    window.addEventListener('resize', () => {
      if (STATE.showFlowPanel) drawFlowPanel();
    });

    document.getElementById('wtv-min-wall').addEventListener('change', (ev) => {
  function detectEqhEql(candles) {
    if (!candles || candles.length < 20) {
      return { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 };
    }
    const slice = candles.slice(-80);
    const curPrice = slice[slice.length - 1].close;
    const highs = [];
    const lows = [];

    for (let i = 2; i < slice.length - 2; i++) {
      const c = slice[i];
      if (c.high >= slice[i - 1].high && c.high >= slice[i + 1].high && c.high >= slice[i - 2].high && c.high >= slice[i + 2].high) {
        highs.push(c.high);
      }
      if (c.low <= slice[i - 1].low && c.low <= slice[i + 1].low && c.low <= slice[i - 2].low && c.low <= slice[i + 2].low) {
        lows.push(c.low);
      }
    }

    let eqHigh = null;
    let eqHighTouches = 0;
    for (const h of highs) {
      if (h < curPrice * 0.998) continue;
      const cluster = highs.filter((x) => Math.abs(x - h) / h <= 0.0014);
      if (cluster.length >= 2 && cluster.length > eqHighTouches) {
        eqHighTouches = cluster.length;
        eqHigh = cluster.reduce((a, b) => a + b, 0) / cluster.length;
      }
    }

    let eqLow = null;
    let eqLowTouches = 0;
    for (const l of lows) {
      if (l > curPrice * 1.002) continue;
      const cluster = lows.filter((x) => Math.abs(x - l) / l <= 0.0014);
      if (cluster.length >= 2 && cluster.length > eqLowTouches) {
        eqLowTouches = cluster.length;
        eqLow = cluster.reduce((a, b) => a + b, 0) / cluster.length;
      }
    }

    return { eqHigh, eqLow, eqHighTouches, eqLowTouches };
  }

  async function checkHigherLowVsBtc(sym, candles, tf) {
    const badge = document.getElementById('wtv-btc-strength-badge');
    STATE.btcHigherLow = false;
    if (!badge) return;

    if (sym === 'BTCUSDT' || !candles || candles.length < 18) {
      badge.style.display = 'none';
      return;
    }

    const btcRaw = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=' + tf + '&limit=20');
    if (!Array.isArray(btcRaw) || btcRaw.length < 16) {
      badge.style.display = 'none';
      return;
    }

    const btcLows = btcRaw.map((k) => parseFloat(k[3]));
    const altLows = candles.slice(-20).map((c) => c.low);

    const btcPrevMin = Math.min.apply(null, btcLows.slice(0, 10));
    const btcLastMin = Math.min.apply(null, btcLows.slice(10));
    const altPrevMin = Math.min.apply(null, altLows.slice(0, 10));
    const altLastMin = Math.min.apply(null, altLows.slice(10));

    // BTC renovou mínima, mas a altcoin segurou Fundo Ascendente
    if (btcLastMin < btcPrevMin * 0.9995 && altLastMin > altPrevMin * 1.0005) {
      STATE.btcHigherLow = true;
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  }

  async function fetchDerivativesFlow(sym, tf) {
    const periodMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' };
    const period = periodMap[tf] || '15m';

    const [oiRaw, lsrRaw] = await Promise.all([
      fetchJsonSafe('https://fapi.binance.com/futures/data/openInterestHist?symbol=' + sym + '&period=' + period + '&limit=45'),
      fetchJsonSafe('https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=' + sym + '&period=' + period + '&limit=45')
    ]);

    STATE.oiSeries = Array.isArray(oiRaw)
      ? oiRaw.map((x) => parseFloat(x.sumOpenInterestValue || x.sumOpenInterest)).filter(Number.isFinite)
      : [];
    STATE.lsrSeries = Array.isArray(lsrRaw)
      ? lsrRaw.map((x) => parseFloat(x.longShortRatio)).filter(Number.isFinite)
      : [];
  }

  function drawFlowPanel() {
    const canvas = document.getElementById('wtv-flow-canvas');
    const readout = document.getElementById('wtv-flow-readout');
    const summary = document.getElementById('wtv-central-summary');
    if (!canvas || !STATE.showFlowPanel) return;

    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(260, rect.width || 320);
    const h = Math.max(95, rect.height || 110);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const oi = STATE.oiSeries;
    const lsr = STATE.lsrSeries;
    const vols = STATE.candles.slice(-45).map((c) => c.volume);

    const padL = 8, padR = 72, padT = 10, padB = 10;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Barras de Volume / Atividade no fundo
    if (vols.length > 1) {
      const maxV = Math.max.apply(null, vols.concat([1]));
      const bw = Math.max(2, (plotW / vols.length) * 0.65);
      for (let i = 0; i < vols.length; i++) {
        const bx = padL + (i / (vols.length - 1)) * plotW - bw / 2;
        const bh = (vols[i] / maxV) * (plotH * 0.55);
        ctx.fillStyle = vols[i] >= maxV * 0.7 ? 'rgba(56,189,248,0.55)' : 'rgba(51,65,85,0.45)';
        ctx.fillRect(bx, h - padB - bh, bw, bh);
      }
    }

    const drawLine = (arr, color) => {
      if (!arr || arr.length < 2) return;
      const mn = Math.min.apply(null, arr);
      const mx = Math.max.apply(null, arr);
      const span = mx - mn || 1;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i++) {
        const x = padL + (i / (arr.length - 1)) * plotW;
        const y = padT + (1 - (arr[i] - mn) / span) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    };

    drawLine(oi, '#34d399');
    drawLine(lsr, '#fb7185');

    const oiPct = oi.length >= 2 && oi[0] > 0 ? ((oi[oi.length - 1] - oi[0]) / oi[0]) * 100 : 0;
    const lsrLast = lsr.length ? lsr[lsr.length - 1] : 0;
    const lsrPct = lsr.length >= 2 && lsr[0] > 0 ? ((lsrLast - lsr[0]) / lsr[0]) * 100 : 0;

    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#34d399';
    ctx.fillText('OI ' + (oiPct >= 0 ? '+' : '') + oiPct.toFixed(1) + '%', w - padR + 5, 22);
    ctx.fillStyle = '#fb7185';
    ctx.fillText('LSR ' + (lsrLast ? lsrLast.toFixed(2) : 'N/D'), w - padR + 5, 42);

    // Diagnóstico da Divergência & Pergunta Central
    let flowTag = 'Fluxo Neutro / Equilibrado';
    let flowColor = '#cbd5e1';
    if (!oi.length && !lsr.length) {
      flowTag = 'Ativo Spot / Sem dados de Futuros OI-LSR';
      flowColor = '#94a3b8';
    } else if (oiPct > 1.2 && lsrPct < -1.0) {
      flowTag = '🟢 ACUMULAÇÃO INSTITUCIONAL (OI↑ + LSR↓)';
      flowColor = '#34d399';
    } else if (oiPct < -1.2 && lsrLast >= 1.95) {
      flowTag = '🔴 VAREJO PRESO EM LONGS (OI↓ + LSR ALTO)';
      flowColor = '#fb7185';
    } else if (oiPct > 1.5 && lsrPct > 1.5) {
      flowTag = '🟡 ALAVANCAGEM EM MASSA (OI↑ + LSR↑ — Vigiar Trap)';
      flowColor = '#fbbf24';
    }

    if (readout) {
      readout.style.color = flowColor;
      readout.textContent = flowTag + (oi.length ? ' • OI: ' + fmtUsd(oi[oi.length - 1]) + ' (' + (oiPct >= 0 ? '+' : '') + oiPct.toFixed(1) + '%) | LSR: ' + lsrLast.toFixed(2) : '');
    }

    if (summary) {
      const topAsk = STATE.walls.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd)[0];
      const topBid = STATE.walls.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd)[0];
      const eqInfo = (STATE.eqhEql.eqHigh ? 'EQH($' + STATE.eqhEql.eqHigh.toPrecision(5) + ') ' : '') +
                     (STATE.eqhEql.eqLow ? 'EQL($' + STATE.eqhEql.eqLow.toPrecision(5) + ')' : '');

      summary.innerHTML =
        '<strong style="color:#22d3ee;">🧠 Pergunta Central (' + STATE.symbol + '):</strong> ' +
        'Maior Parede Acima: <strong style="color:#fb7185;">' + (topAsk ? fmtUsd(topAsk.usd) + ' (+' + topAsk.distPct.toFixed(1) + '%)' : 'N/D') + '</strong> | ' +
        'Abaixo: <strong style="color:#34d399;">' + (topBid ? fmtUsd(topBid.usd) + ' (' + topBid.distPct.toFixed(1) + '%)' : 'N/D') + '</strong>' +
        (eqInfo ? ' | Stops Técnicos: <strong style="color:#e879f9;">' + eqInfo + '</strong>' : '') +
        (STATE.btcHigherLow ? ' | <strong style="color:#67e8f9;">🛡️ Forte na queda do BTC</strong>' : '');
    }
  }

  function renderWyckoffOverlay() {
    if (!STATE.candleSeries) return;
    STATE.wyckoffLines.forEach((l) => STATE.candleSeries.removePriceLine(l));
    STATE.wyckoffLines = [];

    if (!STATE.showWyckoff || STATE.candles.length < 25) {
      STATE.candleSeries.setMarkers([]);
      return;
    }

    const c = STATE.candles;
    const markers = [];

    for (let i = 18; i < c.length; i++) {
      const cur = c[i];
      const prev = c.slice(i - 18, i);
      const localHigh = Math.max.apply(null, prev.map((x) => x.high));
      const localLow = Math.min.apply(null, prev.map((x) => x.low));
      const avgVol = prev.reduce((acc, x) => acc + x.volume, 0) / prev.length;

      const body = Math.abs(cur.close - cur.open) || (cur.high - cur.low) * 0.1;
      const lowerWick = Math.min(cur.open, cur.close) - cur.low;
      const upperWick = cur.high - Math.max(cur.open, cur.close);
      const nearWall = STATE.walls.some((w) => Math.abs(w.price - cur.close) / cur.close <= 0.006);

      if (cur.low < localLow && cur.close > localLow && lowerWick > body * 0.75) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: nearWall ? 'SPRING ★LIQ' : 'SPRING' });
      } else if (cur.high > localHigh && cur.close < localHigh && upperWick > body * 0.75) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#f43f5e', shape: 'arrowDown', text: nearWall ? 'UTAD ★LIQ' : 'UTAD' });
      } else if (cur.close > localHigh && cur.close > cur.open && cur.volume > avgVol * 1.6) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#34d399', shape: 'arrowUp', text: 'SOS' });
      } else if (cur.close < localLow && cur.close < cur.open && cur.volume > avgVol * 1.6) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#fb7185', shape: 'arrowDown', text: 'SOW' });
      } else if (lowerWick > body * 2.2 && cur.close >= cur.open) {
        markers.push({ time: cur.time, position: 'belowBar', color: '#38bdf8', shape: 'circle', text: 'Pavio Compra' });
      } else if (upperWick > body * 2.2 && cur.close <= cur.open) {
        markers.push({ time: cur.time, position: 'aboveBar', color: '#f59e0b', shape: 'circle', text: 'Pavio Venda' });
      }
    }

    STATE.candleSeries.setMarkers(markers.slice(-22));

    const boxSlice = c.slice(-48, -3);
    const boxHigh = Math.max.apply(null, boxSlice.map((x) => x.high));
    const boxLow = Math.min.apply(null, boxSlice.map((x) => x.low));

    STATE.wyckoffLines.push(
      STATE.candleSeries.createPriceLine({
        price: boxHigh,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Topo (AR/UT)'
      }),
      STATE.candleSeries.createPriceLine({
        price: boxLow,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Fundo (SC/ST)'
      })
    );

    // Linhas de Topos Iguais (EQH) e Fundos Iguais (EQL) onde concentram stops técnicos
    STATE.eqhEql = detectEqhEql(c);
    if (STATE.eqhEql.eqHigh) {
      STATE.wyckoffLines.push(
        STATE.candleSeries.createPriceLine({
          price: STATE.eqhEql.eqHigh,
          color: '#e879f9',
          lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'EQH (' + STATE.eqhEql.eqHighTouches + 'x Stops↑)'
        })
      );
    }
    if (STATE.eqhEql.eqLow) {
      STATE.wyckoffLines.push(
        STATE.candleSeries.createPriceLine({
          price: STATE.eqhEql.eqLow,
          color: '#c084fc',
          lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'EQL (' + STATE.eqhEql.eqLowTouches + 'x Stops↓)'
        })
      );
    }
  }

  function connectLiveWs(sym, tf) {
    if (STATE.ws) { try { STATE.ws.close(); } catch (_) {} STATE.ws = null; }
    try {
      const ws = new WebSocket('wss://fstream.binance.com/ws/' + sym.toLowerCase() + '@kline_' + tf);
      STATE.ws = ws;
      ws.onmessage = (ev) => {
        try {
          const k = JSON.parse(ev.data).k;
          if (!k || !STATE.candleSeries) return;
          const bar = {
            time: Math.floor(k.t / 1000),
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c)
          };
          STATE.candleSeries.update(bar);
          if (STATE.volumeSeries) {
            STATE.volumeSeries.update({
              time: bar.time,
              value: parseFloat(k.q) || parseFloat(k.v) * bar.close,
              color: bar.close >= bar.open ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'
            });
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  async function loadAllData() {
    setStatus('⏳ Carregando ' + STATE.symbol + ' (' + STATE.tf.toUpperCase() + ') + Book 4 Corretoras...', false);

    let raw = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/klines?symbol=' + STATE.symbol + '&interval=' + STATE.tf + '&limit=240');
    let isSpotOnly = false;
    if (!Array.isArray(raw) || raw.length < 10) {
      raw = await fetchJsonSafe('https://api.binance.com/api/v3/klines?symbol=' + STATE.symbol + '&interval=' + STATE.tf + '&limit=240');
      isSpotOnly = true;
    }

    if (!Array.isArray(raw) || raw.length < 10) {
      setStatus('⚠️ Par ' + STATE.symbol + ' não encontrado na Binance.', true);
      return;
    }

    STATE.candles = raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4])
    }));

    STATE.candleSeries.setData(STATE.candles);
    STATE.volumeSeries.setData(STATE.candles.map((x) => ({
      time: x.time,
      value: x.volume,
      color: x.close >= x.open ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'
    })));
    STATE.chart.timeScale().fitContent();

    const lastPrice = STATE.candles[STATE.candles.length - 1].close;
    const [walls] = await Promise.all([
      fetchMultiExchangeLiquidity(STATE.symbol, lastPrice),
      fetchDerivativesFlow(STATE.symbol, STATE.tf),
      checkHigherLowVsBtc(STATE.symbol, STATE.candles, STATE.tf)
    ]);
    STATE.walls = walls;

    renderLiquidityOverlay();
    renderWyckoffOverlay();
    drawFlowPanel();
    if (!isSpotOnly) connectLiveWs(STATE.symbol, STATE.tf);

    setStatus('✅ ' + STATE.symbol + ' (' + STATE.tf.toUpperCase() + ') • ' + STATE.walls.length + ' paredes (Binance Perp+Spot + Bybit + OKX)', false);
  }

  function loadSymbol(rawSym) {
    const target = normSym(rawSym || getActiveTerminalSymbol());
    if (!target) return;
    STATE.symbol = target;
    const inp = document.getElementById('wtv-sym-input');
    if (inp) inp.value = target;
    loadAllData();
  }

  async function start() {
    STATE.symbol = getActiveTerminalSymbol();
    mountShell();
    bindControls();

    const loaded = await ensureLightweightCharts();
    if (!loaded) {
      setStatus('❌ Erro ao baixar biblioteca TradingView. Verifique sua conexão.', true);
      return;
    }

    if (!initChartInstance()) {
      setStatus('❌ Erro ao montar o canvas do gráfico.', true);
      return;
    }

    loadAllData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(start, 250));
  } else {
    setTimeout(start, 250);
  }
})();

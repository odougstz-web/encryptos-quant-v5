(function (root) {
  'use strict';
  const sources = new Set(['PAPER_CLOUD', 'PAPER_RADAR', 'PAPER_TERMINAL']);
  const confirmedStates = new Set(['OPEN', 'CLOSING', 'CLOSED']);
  const validId = /^[A-Za-z0-9_-]{1,120}$/;
  const durations = { '1m':60, '5m':300, '15m':900, '30m':1800, '1h':3600, '4h':14400, '1d':86400 };
  const path = 'paper_execution_ledger/';
  function eventsForSymbol(events, symbol) {
    return [...new Set(Object.values(events || {}).filter(e => e?.symbol === symbol &&
      (e.type === 'OPENED' || e.type === 'CLOSED') && sources.has(e.source) &&
      typeof e.positionId === 'string' && validId.test(e.positionId))
      .sort((a,b) => Number(b.at) - Number(a.at)).map(e => e.positionId))].slice(0, 24);
  }

  function confirmedEntries(rows, { symbol, market, now = Date.now() }) {
    if (market !== 'BINANCE_USDM') return [];
    const seen = new Set();
    return rows.flatMap(({ id, row }) => {
      if (!row || row.id !== id || seen.has(id) || row.symbol !== symbol ||
          !sources.has(row.source) || !confirmedStates.has(row.status) || row.legacy === true ||
          !['LONG','SHORT'].includes(row.side)) return [];
      const raw = Number(row.openedAt ?? row.openedSec);
      const ms = raw < 1e12 ? raw * 1000 : raw;
      const price = Number(row.entry ?? row.entryPrice);
      if (!(ms > 0 && ms <= now) || !(price > 0 && Number.isFinite(price))) return [];
      seen.add(id);
      return [{ id, ms, price, status:row.status, long:row.side === 'LONG' }];
    });
  }

  const sideColor = long => long ? '#00ff88' : '#ff4769';
  function markersFor(rows, context) {
    const {tf,candles} = context;
    if (!durations[tf] || !candles?.length) return [];
    const available = new Set(candles.map(c => c.time));
    const step = durations[tf];
    return confirmedEntries(rows,context).flatMap(({id,ms,price,long}) => {
      const time = Math.floor(ms / (step * 1000)) * step;
      if (!available.has(time)) return []; // Never slide the fill onto a neighbouring candle.
      return [{ time, id: 'paper-entry:' + id,
        position: long ? 'belowBar' : 'aboveBar',
        shape: long ? 'arrowUp' : 'arrowDown',
        color: sideColor(long),
        text: (long ? 'B' : 'S') + ' Paper · $' + price }];
    }).sort((a,b) => a.time - b.time);
  }

  function activeLinesFor(rows, context) {
    return confirmedEntries(rows,context).filter(entry => entry.status !== 'CLOSED')
      .map(({id,price,long}) => ({ id, price, color:sideColor(long), title:long ? 'LONG PAPER' : 'SHORT PAPER' }));
  }

  function createLineRenderer() {
    let owner = null;
    const plotted = new Map();
    return function sync(series, lines) {
      if (series !== owner) {
        for (const {handle} of plotted.values()) owner?.removePriceLine(handle);
        plotted.clear();
        owner = series;
      }
      if (!owner) return;
      const wanted = new Map(lines.map(line => [line.id, line]));
      for (const [id, {handle, data}] of plotted) {
        const next = wanted.get(id);
        if (next && next.price === data.price && next.title === data.title && next.color === data.color) {
          wanted.delete(id);
          continue;
        }
        owner.removePriceLine(handle);
        plotted.delete(id);
      }
      for (const [id, data] of wanted) {
        const {price,color,title} = data;
        const handle = owner.createPriceLine({
          price, color, title, lineWidth:2, lineStyle:0, lineVisible:true,
          axisLabelVisible:true, axisLabelColor:color, axisLabelTextColor:'#080a0a'
        });
        plotted.set(id,{ handle,data });
      }
    };
  }

  function mount({ getContext, getSeries, repaint, button }) {
    const config = () => {
      try { return JSON.parse(root.localStorage.getItem('eq_cloud_sync_cfg_v1')) || {}; }
      catch (_) { return {}; }
    };
    const client = root.createDeskCloudClient(config, 'https://encryptos-cloud-default-rtdb.firebaseio.com');
    let reading = false, enabled = true, saved = null;
    const syncLines = createLineRenderer();
    const scope = c => JSON.stringify([c.symbol, config()]);
    const usable = c => c?.market === 'BINANCE_USDM' && c.candles?.length;
    function markers() {
      const c = getContext();
      const match = usable(c) && saved?.scope === scope(c);
      const rows = enabled && match && saved.rows ? saved.rows : null;
      const marks = rows ? markersFor(rows,c) : [];
      const active = rows ? activeLinesFor(rows,c) : [];
      syncLines(getSeries?.(), active);
      let label = 'Entradas Paper';
      if (!enabled) label += ': OFF';
      else if (c?.market === 'BINANCE_SPOT') label += ': só futuros';
      else if (match) label += saved.rows ? ' · ' + new Set([...marks.map(m => m.id.slice('paper-entry:'.length)), ...active.map(l => l.id)]).size : ': indisponíveis';
      if (button && button.textContent !== label) button.textContent = label;
      return marks;
    }
    async function refresh() {
      const c = getContext();
      if (reading || !enabled || root.document.hidden || !usable(c)) return;
      const key = scope(c);
      reading = true;
      try {
        const res = await client.read(path + 'events', {orderBy:'"$key"',limitToLast:120});
        const ids = res.ok ? eventsForSymbol(res.data,c.symbol) : [];
        const records = await Promise.all(ids.map(id => client.read(path + 'positions/' + id)));
        const current = getContext();
        if (current && key === scope(current)) {
          saved = { scope:key, rows: res.ok && (!records.length || records.some(r => r.ok))
            ? records.flatMap((r,i) => r.ok && r.data ? [{id:ids[i],row:r.data}] : []) : null };
        }
      } finally {
        reading = false;
        repaint();
        const current = getContext();
        if (usable(current) && key !== scope(current)) void refresh();
      }
    }
    if (button) button.addEventListener('click', () => {
      enabled = !enabled;
      button.setAttribute('aria-pressed', String(enabled));
      repaint();
      if (enabled) void refresh();
    });
    root.setInterval(refresh, 15000);
    root.document.addEventListener('visibilitychange', refresh);
    return {markers,refresh};
  }

  const api = {eventsForSymbol,markersFor,activeLinesFor,createLineRenderer,mount};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EncryptosChartPaperEntries = api;
})(typeof window !== 'undefined' ? window : globalThis);

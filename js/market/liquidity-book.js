(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.liquidityBook = function (__eqDeps) {

let depthSocket = null;
let depthSymbol = '';
let depthReconnectTimer = null;
let depthReconnectAttempts = 0;
let depthRenderRaf = 0;
let lastDepthSidebarRenderTs = 0;
let depthVisibilityBound = false;

async function fetchMultiExchangeLiquidity(sym, refPrice, signal) {
      const base = sym.replace(/(USDT|USDC)$/, '');
      const [binPerp, binSpot, bybit, okx] = await Promise.all([
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`, signal),
        (0, __eqDeps.fetchJson)(`https://api.binance.com/api/v3/depth?symbol=${sym}&limit=5000`, signal),
        (0, __eqDeps.fetchJson)(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${sym}&limit=200`, signal),
        (0, __eqDeps.fetchJson)(`https://www.okx.com/api/v5/market/books?instId=${base}-USDT-SWAP&sz=400`, signal)
      ]);

      const step = refPrice * 0.004;
      const buckets = new Map();
      const minP = refPrice * 0.55;
      const maxP = refPrice * 1.45;

      const ingest = (levels, side, tag) => {
        if (!Array.isArray(levels)) return;
        for (let i = 0; i < levels.length; i++) {
          const lv = levels[i];
          const p = parseFloat(lv[0]);
          const q = parseFloat(lv[1]);
          if (!Number.isFinite(p) || !Number.isFinite(q) || p < minP || p > maxP) continue;
          const usd = p * q;
          if (usd < 2500) continue;
          const key = `${side}|${Math.round(p / step)}`;
          const cur = buckets.get(key) || { wp: 0, usd: 0, side, tags: new Set() };
          cur.wp += p * usd;
          cur.usd += usd;
          cur.tags.add(tag);
          buckets.set(key, cur);
        }
      };

      if (binPerp) { ingest(binPerp.asks, 'ASK', 'BINANCE_PERP'); ingest(binPerp.bids, 'BID', 'BINANCE_PERP'); }
      if (binSpot) { ingest(binSpot.asks, 'ASK', 'BINANCE_SPOT'); ingest(binSpot.bids, 'BID', 'BINANCE_SPOT'); }
      if (bybit?.result) { ingest(bybit.result.a, 'ASK', 'BYBIT_PERP'); ingest(bybit.result.b, 'BID', 'BYBIT_PERP'); }
      if (okx?.data?.[0]) { ingest(okx.data[0].asks, 'ASK', 'OKX_PERP'); ingest(okx.data[0].bids, 'BID', 'OKX_PERP'); }

      const all = [];
      buckets.forEach((b) => {
        if (b.usd <= 0) return;
        const price = b.wp / b.usd;
        const distPct = ((price - refPrice) / refPrice) * 100;
        const mkt = b.tags.size > 1 ? 'P+S' : Array.from(b.tags)[0];
        all.push({ price, usd: b.usd, side: b.side, distPct, mkt });
      });

      const topAsks = all.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 14);
      const topBids = all.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 14);
      return [...topAsks, ...topBids];
    }

function mergeCoinGlassWalls(baseWalls, cgPack) {
      const out = [...(baseWalls || [])];
      if (!cgPack || (0, __eqDeps.normSym)(cgPack.symbol) !== __eqDeps.STATE.symbol || !Array.isArray(cgPack.walls)) return out;
      const ref = __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1]?.close || cgPack.refPrice || 1;
      for (const w of cgPack.walls) {
        if (!w || !Number.isFinite(w.price) || !Number.isFinite(w.usd) || w.usd < 5000) continue;
        const side = w.side || (w.price >= ref ? 'ASK' : 'BID');
        const distPct = ((w.price - ref) / ref) * 100;
        const exists = out.some((x) => x.side === side && Math.abs(x.price - w.price) / w.price <= 0.003);
        if (!exists) out.push({ price: w.price, usd: w.usd, side, distPct, mkt: w.mkt || 'CG' });
      }
      return out;
    }

function rebuildSortedWallsCache() {
      const filtered = __eqDeps.STATE.walls.filter((w) => w.usd >= __eqDeps.STATE.minWallUsd);
      let maxU = 1;
      for (let i = 0; i < filtered.length; i++) {
        if (filtered[i].usd > maxU) maxU = filtered[i].usd;
      }
      __eqDeps.STATE.maxSortedWallUsd = maxU;
      __eqDeps.STATE.sortedWalls = filtered.sort((a, b) => a.usd - b.usd).map((w) => ({
        ...w,
        ratio: Math.min(1, Math.pow(w.usd / maxU, 0.58)),
        lbl: `${(0, __eqDeps.fmtUsd)(w.usd)} · ${w.mkt}`
      }));
      return filtered;
    }


function aggregateDepthWalls(levels, side, refPrice) {
      if (!Array.isArray(levels) || !(refPrice > 0)) return [];
      // Keep the exchange's actual level prices instead of coarsely binning them by %.
      // This preserves the exact price coordinate of each visible L2 wall.
      const levelsByPrice = new Map();
      for (let i = 0; i < levels.length; i++) {
        const row = levels[i];
        const price = Number(Array.isArray(row) ? row[0] : row && row.p);
        const qty = Number(Array.isArray(row) ? row[1] : row && row.q);
        if (!(price > 0) || !(qty > 0) || price < refPrice * 0.55 || price > refPrice * 1.45) continue;
        const usd = price * qty;
        if (usd < 1500) continue;
        const key = price.toPrecision(14);
        const level = levelsByPrice.get(key) || { price, usd: 0 };
        level.usd += usd;
        levelsByPrice.set(key, level);
      }
      return Array.from(levelsByPrice.values()).map((level) => ({
        price: level.price,
        usd: level.usd,
        side,
        distPct: ((level.price - refPrice) / refPrice) * 100,
        mkt: 'BINANCE_PERP_WS'
      })).sort((a, b) => b.usd - a.usd).slice(0, 16);
    }

function scheduleLiveDepthRender() {
      if (depthRenderRaf) return;
      depthRenderRaf = requestAnimationFrame(() => {
        depthRenderRaf = 0;
        (0, __eqDeps.rebuildSortedWallsCache)();
        (0, __eqDeps.scheduleHeatmapDraw)();
        const now = Date.now();
        if (now - lastDepthSidebarRenderTs >= 1000) {
          lastDepthSidebarRenderTs = now;
          (0, __eqDeps.renderLiquidityOverlay)();
        }
      });
    }

function scheduleDepthReconnect(sym, closedSocket) {
      if (depthSocket !== closedSocket || document.hidden) return;
      if (depthReconnectTimer) clearTimeout(depthReconnectTimer);
      const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(4, depthReconnectAttempts++)));
      depthReconnectTimer = setTimeout(() => {
        depthReconnectTimer = null;
        if (depthSocket === closedSocket && depthSymbol === sym) connectLiveLiquidityDepth(sym);
      }, delay);
    }

function connectLiveLiquidityDepth(rawSym) {
      const sym = String(rawSym || '').toUpperCase();
      if (!sym) return;
      if (!depthVisibilityBound && typeof document !== 'undefined') {
        depthVisibilityBound = true;
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden && depthSymbol && (!depthSocket || depthSocket.readyState >= 2)) connectLiveLiquidityDepth(depthSymbol);
        });
        if (typeof window !== 'undefined') {
          window.addEventListener('online', () => {
            if (depthSymbol && (!depthSocket || depthSocket.readyState >= 2)) connectLiveLiquidityDepth(depthSymbol);
          });
        }
      }
      if (depthSymbol === sym && depthSocket && depthSocket.readyState <= 1) return;
      if (depthReconnectTimer) { clearTimeout(depthReconnectTimer); depthReconnectTimer = null; }
      if (depthSocket) {
        const old = depthSocket;
        depthSocket = null;
        try { old.close(); } catch (_) {}
      }
      depthSymbol = sym;
      try {
        const ws = new WebSocket('wss://fstream.binance.com/public/ws/' + sym.toLowerCase() + '@depth20@100ms');
        depthSocket = ws;
        ws.onopen = () => {
          if (depthSocket === ws) {
            depthReconnectAttempts = 0;
            __eqDeps.STATE.liquidityDepthStatus = 'connected';
          }
        };
        ws.onmessage = (ev) => {
          if (depthSocket !== ws) return;
          try {
            const message = JSON.parse(ev.data);
            const data = message && (message.data || message);
            if (!data || !Array.isArray(data.b) || !Array.isArray(data.a)) return;
            if (data.s && String(data.s).toUpperCase() !== sym) return;
            const candles = __eqDeps.STATE.candles || [];
            const refPrice = Number(candles[candles.length - 1] && candles[candles.length - 1].close);
            if (!(refPrice > 0)) return;
            const liveWalls = aggregateDepthWalls(data.a, 'ASK', refPrice)
              .concat(aggregateDepthWalls(data.b, 'BID', refPrice));
            // Keep spot, other exchanges and cloud walls. Replace only the Binance perp snapshot.
            __eqDeps.STATE.walls = (__eqDeps.STATE.walls || []).filter((wall) =>
              wall.mkt !== 'BINANCE_PERP' && wall.mkt !== 'BINANCE_PERP_WS' && wall.mkt !== 'BINANCE_PERP_STALE'
            ).concat(liveWalls);
            __eqDeps.STATE.liquidityDepthStatus = 'live';
            __eqDeps.STATE.liquidityDepthUpdatedAt = Number(data.E || data.T) || Date.now();
            scheduleLiveDepthRender();
          } catch (_) {}
        };
        ws.onerror = () => {
          if (depthSocket === ws) {
            try { ws.close(); } catch (_) {}
          }
        };
        ws.onclose = () => {
          if (depthSocket !== ws) return;
          __eqDeps.STATE.liquidityDepthStatus = 'stale';
          __eqDeps.STATE.walls = (__eqDeps.STATE.walls || []).map((wall) =>
            wall.mkt === 'BINANCE_PERP_WS' ? Object.assign({}, wall, { mkt: 'BINANCE_PERP_STALE' }) : wall
          );
          scheduleLiveDepthRender();
          scheduleDepthReconnect(sym, ws);
        };
      } catch (_) {
        depthSocket = null;
        scheduleDepthReconnect(sym, null);
      }
    }

function scheduleHeatmapDraw() {
      if (__eqDeps.STATE.heatmapRaf) return;
      __eqDeps.STATE.heatmapRaf = requestAnimationFrame(() => {
        __eqDeps.STATE.heatmapRaf = 0;
        (0, __eqDeps.drawHeatmapOverlay)();
      });
    }

    return { fetchMultiExchangeLiquidity, mergeCoinGlassWalls, rebuildSortedWallsCache, scheduleHeatmapDraw, connectLiveLiquidityDepth, aggregateDepthWalls };
  };
})(window);

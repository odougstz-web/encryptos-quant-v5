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
let depthBook = null;
let depthBuffer = [];
let depthSnapshotBusyWs = null;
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

function restartDepthStream(sym, ws, useBackoff) {
      if (depthSocket !== ws) return;
      __eqDeps.STATE.liquidityDepthStatus = 'resync';
      depthBook = null;
      depthBuffer = [];
      depthSocket = null;
      try { ws.close(); } catch (_) {}
      if (depthReconnectTimer) clearTimeout(depthReconnectTimer);
      const delay = useBackoff
        ? Math.min(15000, 1000 * Math.pow(2, Math.min(4, depthReconnectAttempts++)))
        : 500;
      depthReconnectTimer = setTimeout(() => {
        depthReconnectTimer = null;
        if (depthSymbol === sym) connectLiveLiquidityDepth(sym);
      }, delay);
    }

function isDepthUpdateContinuous(lastUpdateId, firstEvent, data) {
      const currentId = Number(lastUpdateId);
      const firstId = Number(data && data.U);
      const finalId = Number(data && data.u);
      const previousFinalId = Number(data && data.pu);
      if (!Number.isFinite(currentId) || !Number.isFinite(firstId) || !Number.isFinite(finalId)) return false;
      if (firstEvent) return firstId <= currentId + 1 && finalId >= currentId + 1;
      return previousFinalId === currentId;
    }

function publishDepthBook(sym, status, updatedAt) {
      const candles = __eqDeps.STATE.candles || [];
      const refPrice = Number(candles[candles.length - 1] && candles[candles.length - 1].close);
      if (!depthBook || !(refPrice > 0)) return;
      const topBids = Array.from(depthBook.bids.values())
        .sort((a, b) => b.price - a.price).slice(0, 100);
      const topAsks = Array.from(depthBook.asks.values())
        .sort((a, b) => a.price - b.price).slice(0, 100);
      const liveWalls = aggregateDepthWalls(topAsks.map((v) => [v.price, v.qty]), 'ASK', refPrice)
        .concat(aggregateDepthWalls(topBids.map((v) => [v.price, v.qty]), 'BID', refPrice));
      __eqDeps.STATE.walls = (__eqDeps.STATE.walls || []).filter((wall) =>
        wall.mkt !== 'BINANCE_PERP' && wall.mkt !== 'BINANCE_PERP_WS' && wall.mkt !== 'BINANCE_PERP_STALE'
      ).concat(liveWalls);
      __eqDeps.STATE.liquidityDepthStatus = status;
      __eqDeps.STATE.liquidityDepthUpdatedAt = Number(updatedAt) || Date.now();
      scheduleLiveDepthRender();
    }

function applyDepthUpdates(data, sym, ws) {
      if (depthSocket !== ws || !depthBook || !depthBook.ready) return false;
      if (data.s && String(data.s).toUpperCase() !== sym) return false;
      const finalId = Number(data.u);
      if (!Number.isFinite(finalId)) return false;
      if (finalId <= depthBook.lastUpdateId) return true;

      if (!isDepthUpdateContinuous(depthBook.lastUpdateId, depthBook.firstEvent, data)) {
        restartDepthStream(sym, ws, false);
        return false;
      }
      if (depthBook.firstEvent) depthBook.firstEvent = false;

      const applySide = (rows, sideMap) => {
        if (!Array.isArray(rows)) return;
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const price = Number(Array.isArray(row) ? row[0] : row && row.p);
          const qty = Number(Array.isArray(row) ? row[1] : row && row.q);
          if (!(price > 0) || !Number.isFinite(qty) || qty < 0) continue;
          const key = price.toPrecision(14);
          if (qty === 0) sideMap.delete(key);
          else sideMap.set(key, { price, qty });
        }
      };
      applySide(data.b, depthBook.bids);
      applySide(data.a, depthBook.asks);
      const trimSide = (sideMap, isBid) => {
        if (sideMap.size <= 1200) return;
        const keep = Array.from(sideMap.values())
          .sort((a, b) => isBid ? b.price - a.price : a.price - b.price)
          .slice(0, 1200);
        sideMap.clear();
        keep.forEach((level) => sideMap.set(level.price.toPrecision(14), level));
      };
      trimSide(depthBook.bids, true);
      trimSide(depthBook.asks, false);
      depthBook.lastUpdateId = finalId;

      depthReconnectAttempts = 0;
      publishDepthBook(sym, 'live', data.E || data.T);
      return true;
    }

async function loadDepthSnapshot(sym, ws) {
      if (depthSnapshotBusyWs === ws || depthSocket !== ws) return;
      depthSnapshotBusyWs = ws;
      try {
        const snapshot = await (0, __eqDeps.fetchJson)(
          'https://fapi.binance.com/fapi/v1/depth?symbol=' + encodeURIComponent(sym) + '&limit=1000'
        );
        if (depthSocket !== ws) return;
        const lastUpdateId = Number(snapshot && snapshot.lastUpdateId);
        if (!Number.isFinite(lastUpdateId) || !Array.isArray(snapshot.bids) || !Array.isArray(snapshot.asks)) {
          throw new Error('Snapshot de profundidade inválido');
        }
        const bids = new Map();
        const asks = new Map();
        const seedSide = (rows, target) => {
          rows.forEach((row) => {
            const price = Number(row && row[0]), qty = Number(row && row[1]);
            if (price > 0 && qty > 0) target.set(price.toPrecision(14), { price, qty });
          });
        };
        seedSide(snapshot.bids, bids);
        seedSide(snapshot.asks, asks);
        depthBook = { bids, asks, lastUpdateId, firstEvent: true, ready: true };

        const buffered = depthBuffer.slice().sort((a, b) => Number(a.u) - Number(b.u));
        depthBuffer = [];
        for (const event of buffered) {
          if (depthSocket !== ws || !depthBook) return;
          if (Number(event.u) <= depthBook.lastUpdateId) continue;
          if (!applyDepthUpdates(event, sym, ws)) return;
        }
        if (depthSocket === ws && depthBook && depthBook.firstEvent) publishDepthBook(sym, 'connected', Date.now());
      } catch (_) {
        if (depthSocket === ws) restartDepthStream(sym, ws, true);
      } finally {
        if (depthSnapshotBusyWs === ws) depthSnapshotBusyWs = null;
      }
    }

function disconnectLiveLiquidityDepth() {
      if (depthReconnectTimer) { clearTimeout(depthReconnectTimer); depthReconnectTimer = null; }
      if (depthRenderRaf) { cancelAnimationFrame(depthRenderRaf); depthRenderRaf = 0; }
      const old = depthSocket;
      depthSocket = null;
      depthBook = null;
      depthBuffer = [];
      depthSymbol = '';
      depthSnapshotBusyWs = null;
      if (old) { try { old.close(); } catch (_) {} }
      __eqDeps.STATE.walls = (__eqDeps.STATE.walls || []).filter((wall) =>
        wall.mkt !== 'BINANCE_PERP' && wall.mkt !== 'BINANCE_PERP_WS' && wall.mkt !== 'BINANCE_PERP_STALE'
      );
      __eqDeps.STATE.liquidityDepthStatus = 'offline';
      __eqDeps.STATE.liquidityDepthUpdatedAt = null;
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
      depthBook = null;
      depthBuffer = [];
      try {
        const ws = new WebSocket('wss://fstream.binance.com/public/ws/' + sym.toLowerCase() + '@depth@100ms');
        depthSocket = ws;
        ws.onopen = () => {
          if (depthSocket === ws) {
            __eqDeps.STATE.liquidityDepthStatus = 'connecting';
            loadDepthSnapshot(sym, ws);
          }
        };
        ws.onmessage = (ev) => {
          if (depthSocket !== ws) return;
          try {
            const message = JSON.parse(ev.data);
            const data = message && (message.data || message);
            if (!data || !Array.isArray(data.b) || !Array.isArray(data.a)) return;
            if (!depthBook || !depthBook.ready) {
              depthBuffer.push(data);
              if (depthBuffer.length > 1500) depthBuffer.shift();
              return;
            }
            applyDepthUpdates(data, sym, ws);
          } catch (_) {}
        };
        ws.onerror = () => {
          if (depthSocket === ws) {
            __eqDeps.STATE.liquidityDepthStatus = 'error';
            try { ws.close(); } catch (_) {}
          }
        };
        ws.onclose = () => {
          if (depthSocket !== ws) return;
          __eqDeps.STATE.liquidityDepthStatus = 'stale';
          __eqDeps.STATE.walls = (__eqDeps.STATE.walls || []).map((wall) =>
            wall.mkt === 'BINANCE_PERP_WS' ? Object.assign({}, wall, { mkt: 'BINANCE_PERP_STALE' }) : wall
          );
          depthBook = null;
          depthBuffer = [];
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

    return { fetchMultiExchangeLiquidity, mergeCoinGlassWalls, rebuildSortedWallsCache, scheduleHeatmapDraw, connectLiveLiquidityDepth, disconnectLiveLiquidityDepth, aggregateDepthWalls, isDepthUpdateContinuous };
  };
})(window);

(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.liquidityBook = function (__eqDeps) {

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

      if (binPerp) { ingest(binPerp.asks, 'ASK', 'PERP'); ingest(binPerp.bids, 'BID', 'PERP'); }
      if (binSpot) { ingest(binSpot.asks, 'ASK', 'SPOT'); ingest(binSpot.bids, 'BID', 'SPOT'); }
      if (bybit?.result) { ingest(bybit.result.a, 'ASK', 'PERP'); ingest(bybit.result.b, 'BID', 'PERP'); }
      if (okx?.data?.[0]) { ingest(okx.data[0].asks, 'ASK', 'PERP'); ingest(okx.data[0].bids, 'BID', 'PERP'); }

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

function scheduleHeatmapDraw() {
      if (__eqDeps.STATE.heatmapRaf) return;
      __eqDeps.STATE.heatmapRaf = requestAnimationFrame(() => {
        __eqDeps.STATE.heatmapRaf = 0;
        (0, __eqDeps.drawHeatmapOverlay)();
      });
    }

    return { fetchMultiExchangeLiquidity, mergeCoinGlassWalls, rebuildSortedWallsCache, scheduleHeatmapDraw };
  };
})(window);

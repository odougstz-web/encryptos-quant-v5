(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalLive = function (__eqDeps) {

async function syncLiveFundingRates() {
      try {
        const res = await fetch('https://fapi.binance.com/fapi/v1/premiumIndex');
        if (!res.ok) return;
        const arr = await res.json();
        let cnt = 0;
        for (const it of arr || []) {
          if (it?.symbol) {
            __eqDeps.state.liveFundingMap[it.symbol] = { rate: parseFloat(it.lastFundingRate), mark: parseFloat(it.markPrice) };
            cnt++;
          }
        }
        document.getElementById('fundingSyncStatus').textContent = `${cnt} pares OK`;
      } catch (_) {
        document.getElementById('fundingSyncStatus').textContent = 'Offline';
      }
    }

function tickPaperBotPrice(sym, price) {
      __eqDeps.state.livePrices[sym] = price;
      if (sym === 'BTCUSDT') {
        __eqDeps.state.wsStats.btcPrice = price;
        const el = document.getElementById('btcLivePriceHeader');
        if (el) el.textContent = '$' + (0, __eqDeps.fmtPrice)(price);
      }
      if (sym === __eqDeps.state.selectedSymbol) {
        const el = document.getElementById('liveSymPrice');
        if (el) el.textContent = '$' + (0, __eqDeps.fmtPrice)(price);
      }

      const openSnap = [...__eqDeps.state.openPositions];
      let touched = false;
      for (const pos of openSnap) {
        if (pos.symbol !== sym) continue;
        pos.lastPrice = price;
        touched = true;
        if (pos.side === 'LONG') {
          if (price <= pos.activeStop) { (0, __eqDeps.closePaperPosition)(pos, pos.activeStop, pos.hitLiq1 ? 'Break-Even' : 'Stop Loss'); continue; }
          if (!pos.hitLiq1 && pos.target1 > 0 && price >= pos.target1) {
            pos.hitLiq1 = true;
            const partQty = pos.initialQty * 0.25;
            pos.realizedUsd += (pos.target1 - pos.entry) * partQty;
            pos.remQty = Math.max(0, pos.remQty - partQty);
            pos.activeStop = Number((pos.entry * 1.0018).toPrecision(7));
            (0, __eqDeps.saveRiskState)();
            (0, __eqDeps.showToast)(`🛡️ ${pos.symbol} bateu Liq 1! Parcial 25% + Stop no Break-Even.`, 'success');
          }
          if (pos.target2 > 0 && price >= pos.target2) { (0, __eqDeps.closePaperPosition)(pos, pos.target2, 'Alvo Surf Máx'); }
        } else {
          if (price >= pos.activeStop) { (0, __eqDeps.closePaperPosition)(pos, pos.activeStop, pos.hitLiq1 ? 'Break-Even' : 'Stop Loss'); continue; }
          if (!pos.hitLiq1 && pos.target1 > 0 && price <= pos.target1) {
            pos.hitLiq1 = true;
            const partQty = pos.initialQty * 0.25;
            pos.realizedUsd += (pos.entry - pos.target1) * partQty;
            pos.remQty = Math.max(0, pos.remQty - partQty);
            pos.activeStop = Number((pos.entry * 0.9982).toPrecision(7));
            (0, __eqDeps.saveRiskState)();
            (0, __eqDeps.showToast)(`🛡️ ${pos.symbol} bateu Liq 1! Parcial 25% + Stop no Break-Even.`, 'success');
          }
          if (pos.target2 > 0 && price <= pos.target2) { (0, __eqDeps.closePaperPosition)(pos, pos.target2, 'Alvo Surf Máx'); }
        }
      }
      if (touched && __eqDeps.state.activeTab === 'risk') (0, __eqDeps.renderRiskAndPaperBot)();
    }

function connectLiveWebSocket() {
      const syms = new Set(['BTCUSDT', __eqDeps.state.selectedSymbol, ...__eqDeps.state.openPositions.map((p) => p.symbol)]);
      const streams = [];
      syms.forEach((s) => {
        const low = s.toLowerCase();
        streams.push(`${low}@miniTicker`);
      });
      streams.push(`${__eqDeps.state.selectedSymbol.toLowerCase()}@aggTrade`);
      const key = streams.sort().join('/');
      if (key === __eqDeps.state.wsStreamKey && __eqDeps.state.ws && __eqDeps.state.ws.readyState === WebSocket.OPEN) return;
      __eqDeps.state.wsStreamKey = key;

      if (__eqDeps.state.ws) { try { __eqDeps.state.ws.close(); } catch (_) {} }
      try {
        const ws = new WebSocket(`wss://fstream.binance.com/stream?streams=${streams.join('/')}`);
        __eqDeps.state.ws = ws;
        ws.onopen = () => {
          __eqDeps.state.wsStats.connected = true;
          document.getElementById('liveStreamDot').className = 'w-1.5 h-1.5 rounded-full bg-[#00ff88]';
          document.getElementById('liveStreamLabel').textContent = 'LIVE';
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            const d = msg?.data;
            if (!d) return;
            if (d.e === '24hrMiniTicker' && d.s) {
              (0, __eqDeps.tickPaperBotPrice)(d.s.toUpperCase(), parseFloat(d.c));
            } else if (d.e === 'aggTrade' && d.s?.toUpperCase() === __eqDeps.state.selectedSymbol) {
              const p = parseFloat(d.p), q = parseFloat(d.q), now = Date.now();
              (0, __eqDeps.tickPaperBotPrice)(__eqDeps.state.selectedSymbol, p);
              const usd = p * q;
              __eqDeps.state.wsStats.symCvdUsd += d.m ? -usd : usd;
              __eqDeps.state.wsStats.symTradesWindow.push(now);
              const cutoff = now - 5000;
              while (__eqDeps.state.wsStats.symTradesWindow.length && __eqDeps.state.wsStats.symTradesWindow[0] < cutoff) __eqDeps.state.wsStats.symTradesWindow.shift();
              const tpsEl = document.getElementById('liveSymTps');
              const cvdEl = document.getElementById('liveSymCvd');
              if (tpsEl) tpsEl.textContent = `${(__eqDeps.state.wsStats.symTradesWindow.length / 5).toFixed(1)}/s`;
              if (cvdEl) {
                cvdEl.textContent = (0, __eqDeps.fmtUsd)(__eqDeps.state.wsStats.symCvdUsd);
                cvdEl.className = `font-bold ${(0, __eqDeps.signedToneText)(__eqDeps.state.wsStats.symCvdUsd, 50000, 1000, -1000, -50000)}`;
              }
            }
          } catch (_) {}
        };
        ws.onclose = () => {
          document.getElementById('liveStreamDot').className = 'w-1.5 h-1.5 rounded-full bg-[#f97316]';
          document.getElementById('liveStreamLabel').textContent = 'SYNC';
        };
      } catch (_) {}
    }

    return { syncLiveFundingRates, tickPaperBotPrice, connectLiveWebSocket };
  };
})(window);

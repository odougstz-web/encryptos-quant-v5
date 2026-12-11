(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartData = function (__eqDeps) {

function checkBtcRelativeStrength() {
      const badge = document.getElementById('hdr-btc-badge');
      if (!badge || __eqDeps.STATE.symbol === 'BTCUSDT' || __eqDeps.STATE.candles.length < 16 || __eqDeps.STATE.btcCandles.length < 16) {
        badge?.classList.add('hidden');
        return;
      }
      const c = __eqDeps.STATE.candles, b = __eqDeps.STATE.btcCandles;
      const altRet = ((c[c.length - 1].close - c[c.length - 13].close) / Math.max(1e-9, c[c.length - 13].close)) * 100;
      const btcRet = ((b[b.length - 1].close - b[b.length - 13].close) / Math.max(1e-9, b[b.length - 13].close)) * 100;
      const btcLowerLow = Math.min(...b.slice(-6).map((x) => x.low)) < Math.min(...b.slice(-14, -6).map((x) => x.low));
      const altHigherLow = Math.min(...c.slice(-6).map((x) => x.low)) > Math.min(...c.slice(-14, -6).map((x) => x.low));
      __eqDeps.STATE.btcHigherLow = btcLowerLow && altHigherLow;
      const diff = altRet - btcRet;

      if (__eqDeps.STATE.btcHigherLow) {
        badge.textContent = '🛡️ HL vs BTC';
        badge.className = 'px-1.5 py-0.5 rounded-md badge-great font-mono text-[9.5px] font-bold truncate';
      } else if (diff >= 0.6) {
        badge.textContent = `+${diff.toFixed(1)}% vs BTC`;
        badge.className = `px-1.5 py-0.5 rounded-md ${diff >= 2.2 ? 'badge-great' : 'badge-good'} font-mono text-[9.5px] font-bold truncate`;
      } else {
        badge.classList.add('hidden');
      }
    }

function ingestTimelinePack(pack, notify = true) {
      if (!pack || !Array.isArray(pack.rows) || !pack.rows.length) return false;
      const sym = (0, __eqDeps.normSym)(pack.symbol || __eqDeps.STATE.symbol);
      __eqDeps.STATE.timelineMap[sym] = pack.rows;
      if (sym === __eqDeps.STATE.symbol) {
        const b = document.getElementById('tl-count-badge');
        if (b) b.textContent = `(${pack.rows.length}m)`;
        (0, __eqDeps.computeCandleIndicatorSeries)();
        (0, __eqDeps.computeTimelineFlipMarkers)();
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.renderIndicatorSubPanes)();
        (0, __eqDeps.renderSignalsSidebar)();
        if (pack.autoRunAi) setTimeout(() => (0, __eqDeps.runAiAnalysis)(false), 200);
      }
      if (notify && !pack.fromCloud) (0, __eqDeps.showToast)(`⚡ Timeline ${sym} (${pack.rows.length}m) acoplado!`, 'ok');
      return true;
    }

function ingestEassetsJson(rawInput, notify = true) {
      if (!rawInput) return false;
      let obj = rawInput;
      if (typeof rawInput === 'string') {
        const trimmed = rawInput.trim();
        if (!trimmed) return false;
        try { obj = JSON.parse(trimmed); } catch (_) {
          if (window.EncryptosBacktestEngine?.parseTimelineRawText) {
            const rows = window.EncryptosBacktestEngine.parseTimelineRawText(trimmed);
            if (rows.length) return (0, __eqDeps.ingestTimelinePack)({ symbol: __eqDeps.STATE.symbol, rows }, notify);
          }
          return false;
        }
      }
      if (!obj || typeof obj !== 'object') return false;
      if (obj.__timeline || Array.isArray(obj.rows)) return (0, __eqDeps.ingestTimelinePack)(obj, notify);

      const root = (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data))
        ? obj.data
        : (obj.coins && typeof obj.coins === 'object' ? obj.coins : obj);

      let cnt = 0;
      for (const [k, v] of Object.entries(root)) {
        if (!v || typeof v !== 'object') continue;
        const s = (0, __eqDeps.normSym)(k);
        if (s.length >= 5 && !['MANIFEST', 'METADATA', 'SCHEMAUSDT'].includes(s)) {
          __eqDeps.STATE.eassetsMap[s] = v;
          cnt++;
        }
      }
      const totalKnown = Object.keys(__eqDeps.STATE.eassetsMap).length;
      const badge = document.getElementById('eassets-count-badge');
      if (badge) badge.textContent = `(${totalKnown})`;

      if (cnt > 0 && __eqDeps.STATE.candles.length) {
        (0, __eqDeps.computeCandleIndicatorSeries)();
        (0, __eqDeps.computeTimelineFlipMarkers)();
        (0, __eqDeps.renderEassetsChartOverlay)();
        (0, __eqDeps.renderIndicatorSubPanes)();
        (0, __eqDeps.applyChartMarkers)();
      }
      if (notify && !obj.fromCloud && cnt > 0) (0, __eqDeps.showToast)(`✅ eAssets sincronizado (${cnt} moedas)!`, 'ok');
      return cnt > 0;
    }

function syncAiToggleButton() {
      const btn = document.getElementById('btn-ind-ai');
      if (!btn) return;
      const on = Boolean(__eqDeps.STATE.aiAnalyzed && __eqDeps.STATE.showAi);
      btn.textContent = on ? '🤖 IA: ON' : '🤖 IA: OFF';
      btn.className = on
        ? 'px-2 border bg-white text-[#050506] border-white font-extrabold transition'
        : 'px-2 border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
    }

function renderEassetsToggleButtons() {
      const bar = document.getElementById('eassets-toggles-bar');
      if (!bar) return;
      bar.innerHTML = __eqDeps.EASSETS_METRICS.map((m) => {
        const on = Boolean(__eqDeps.STATE.eassetsToggles[m.key]);
        const cls = on
          ? 'bg-white text-[#050506] border-white font-bold'
          : 'text-[#8a8a95] border-terminal-800 bg-terminal-900 hover:text-white';
        return `<button type="button" data-eas-key="${m.key}" class="px-2 py-0.5 rounded-md border transition ${cls}">${m.label}</button>`;
      }).join('');
    }

function readCoinEasSeries(coinObj, baseKey, tf) {
      if (!coinObj || typeof coinObj !== 'object') return [];
      const tfMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D' };
      const mapped = tfMap[tf] || tf;
      const keys = [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, `${baseKey}:5m`, `${baseKey}:1m`, baseKey];
      for (const k of keys) {
        const raw = coinObj[k];
        if (Array.isArray(raw) && raw.length) {
          return raw.map((x) => Number(Array.isArray(x) ? x[x.length - 1] : x)).filter((n) => Number.isFinite(n));
        }
        if (Number.isFinite(Number(raw))) return [Number(raw)];
      }
      return [];
    }

function computeCandleIndicatorSeries() {
      const c = __eqDeps.STATE.candles;
      if (!Array.isArray(c) || c.length < 5) { __eqDeps.STATE.computedSeries = {}; return; }

      const tfSec = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[__eqDeps.STATE.tf] || 900;
      const e9 = (0, __eqDeps.calcEma)(c, 9), e21 = (0, __eqDeps.calcEma)(c, 21), e50 = (0, __eqDeps.calcEma)(c, 50);

      const rsiVals = new Array(c.length).fill(50);
      let ag = 0, al = 0;
      for (let i = 1; i < c.length; i++) {
        const diff = c[i].close - c[i - 1].close;
        const g = diff > 0 ? diff : 0, l = diff < 0 ? -diff : 0;
        ag = i <= 14 ? (ag * (i - 1) + g) / i : (ag * 13 + g) / 14;
        al = i <= 14 ? (al * (i - 1) + l) / i : (al * 13 + l) / 14;
        rsiVals[i] = Number((100 - 100 / (1 + (al === 0 ? 100 : ag / al))).toFixed(2));
      }

      const btcMap = new Map((__eqDeps.STATE.btcCandles || []).map((b) => [b.time, b.close]));
      let lastBtc = __eqDeps.STATE.btcCandles?.[0]?.close || 1;
      const ratioCandles = c.map((b) => {
        if (btcMap.has(b.time)) lastBtc = btcMap.get(b.time);
        return { time: b.time, close: __eqDeps.STATE.symbol === 'BTCUSDT' ? b.close : b.close / Math.max(1e-9, lastBtc) };
      });
      const rf = (0, __eqDeps.calcEma)(ratioCandles, 6), rs = (0, __eqDeps.calcEma)(ratioCandles, 18);

      const oiByTime = new Map();
      let oiPtr = 0;
      for (let i = 0; i < c.length; i++) {
        while (oiPtr + 1 < __eqDeps.STATE.oiPoints.length && __eqDeps.STATE.oiPoints[oiPtr + 1].time <= c[i].time + tfSec) oiPtr++;
        if (__eqDeps.STATE.oiPoints.length) oiByTime.set(c[i].time, __eqDeps.STATE.oiPoints[oiPtr].value);
      }

      const lsrByTime = new Map();
      let lsrPtr = 0;
      for (let i = 0; i < c.length; i++) {
        while (lsrPtr + 1 < __eqDeps.STATE.lsrPoints.length && __eqDeps.STATE.lsrPoints[lsrPtr + 1].time <= c[i].time + tfSec) lsrPtr++;
        if (__eqDeps.STATE.lsrPoints.length) lsrByTime.set(c[i].time, __eqDeps.STATE.lsrPoints[lsrPtr].value);
      }

      const out = {};
      __eqDeps.EASSETS_METRICS.forEach((m) => { out[m.key] = { label: m.label, lineCol: m.lineCol, data: [] }; });

      const tpsArr = new Array(c.length).fill(0);
      for (let i = 0; i < c.length; i++) {
        const bar = c[i];
        const trades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
        const tps = Number((trades / tfSec).toFixed(2));
        tpsArr[i] = tps;
        const trdMin = Number((tps * 60).toFixed(0));

        let bSum = 0, bCnt = 0;
        for (let k = Math.max(0, i - 18); k < i; k++) { bSum += tpsArr[k]; bCnt++; }
        const bAvg = bCnt ? Math.max(0.2, bSum / bCnt) : Math.max(0.2, tps);
        const r = tps / bAvg;
        const trdLvl = r >= 3.0 ? 5 : r >= 2.3 ? 4 : r >= 1.75 ? 3 : r >= 1.4 ? 2 : r >= 1.2 ? 1 : 0;

        const emaScore = (bar.close > e9[i].value ? 2 : -2) + (e9[i].value > e21[i].value ? 2 : -2) + (e21[i].value > e50[i].value ? 2 : -2);
        const expVal = Number((((e9[i].value - e21[i].value) / Math.max(1e-9, e21[i].value)) * 1000).toFixed(2));
        const expBtcVal = __eqDeps.STATE.symbol === 'BTCUSDT'
          ? expVal
          : Number((((rf[i].value - rs[i].value) / Math.max(1e-9, rs[i].value)) * 1000).toFixed(2));

        let rngLvl = 1;
        if (i >= 18) {
          const w10 = c.slice(i - 10, i + 1), w35 = c.slice(Math.max(0, i - 35), i + 1);
          const sp10 = Math.max(...w10.map((x) => x.high)) - Math.min(...w10.map((x) => x.low));
          const sp35 = Math.max(1e-9, Math.max(...w35.map((x) => x.high)) - Math.min(...w35.map((x) => x.low)));
          const cr = sp10 / sp35;
          rngLvl = cr <= 0.25 ? 5 : cr <= 0.35 ? 4 : cr <= 0.46 ? 3 : cr <= 0.60 ? 2 : 1;
        }

        const refOpen = c[Math.max(0, i - 24)].open || bar.open;
        const dailyChg = Number((((bar.close - refOpen) / Math.max(1e-9, refOpen)) * 100).toFixed(2));

        out.ema_trend.data.push({ time: bar.time, value: emaScore });
        out.rsi.data.push({ time: bar.time, value: rsiVals[i] });
        out.trades_second.data.push({ time: bar.time, value: tps });
        out.trades_minute.data.push({ time: bar.time, value: trdMin });
        out.trades_level.data.push({ time: bar.time, value: trdLvl });
        out.exp.data.push({ time: bar.time, value: expVal });
        out.exp_btc.data.push({ time: bar.time, value: expBtcVal });
        out.range_level.data.push({ time: bar.time, value: rngLvl });
        if (lsrByTime.has(bar.time)) out.lsr.data.push({ time: bar.time, value: lsrByTime.get(bar.time) });
        if (oiByTime.has(bar.time)) out.oi.data.push({ time: bar.time, value: oiByTime.get(bar.time) });
        out.daily.data.push({ time: bar.time, value: dailyChg });
      }

      const coinEas = __eqDeps.STATE.eassetsMap[__eqDeps.STATE.symbol] || window.EncryptosCloudSync?.getCoinSnapshot?.(__eqDeps.STATE.symbol) || null;
      if (coinEas) {
        const overlayKeys = ['ema_trend', 'rsi', 'trades_second', 'trades_minute', 'trades_level', 'exp', 'exp_btc', 'range_level'];
        for (const k of overlayKeys) {
          const ser = (0, __eqDeps.readCoinEasSeries)(coinEas, k, __eqDeps.STATE.tf);
          if (ser.length >= 1 && out[k]?.data?.length) {
            const offset = out[k].data.length - ser.length;
            for (let s = 0; s < ser.length; s++) {
              const idx = offset + s;
              if (idx >= 0 && idx < out[k].data.length && Number.isFinite(ser[s])) out[k].data[idx].value = ser[s];
            }
          }
        }
      }
      __eqDeps.STATE.computedSeries = out;
    }

    return { checkBtcRelativeStrength, ingestTimelinePack, ingestEassetsJson, syncAiToggleButton, renderEassetsToggleButtons, readCoinEasSeries, computeCandleIndicatorSeries };
  };
})(window);

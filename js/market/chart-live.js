(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartLive = function (__eqDeps) {

let klineFreshnessTimer = null;
let klineReconnectTimer = null;
let klineReconnectAttempts = 0;
let derivativesRefreshTimer = null;
const derivativesBusySeqs = new Set();
let lastLsrRefreshTs = 0;
let onlineReconnectBound = false;
let depthContextSymbol = '';
let pendingKlineContext = null;
const isCurrentKline = (ws, symbol, tf) => __eqDeps.STATE.ws === ws && __eqDeps.STATE.symbol === symbol && __eqDeps.STATE.tf === tf;

function mergeTimedPoints(existing, incoming, maxPoints) {
      const merged = new Map();
      (Array.isArray(existing) ? existing : []).forEach((p) => {
        if (p && Number.isFinite(Number(p.time)) && Number.isFinite(Number(p.value))) {
          merged.set(Number(p.time), { time: Number(p.time), value: Number(p.value) });
        }
      });
      (Array.isArray(incoming) ? incoming : []).forEach((p) => {
        if (p && Number.isFinite(Number(p.time)) && Number.isFinite(Number(p.value))) {
          merged.set(Number(p.time), { time: Number(p.time), value: Number(p.value) });
        }
      });
      return Array.from(merged.values()).sort((a, b) => a.time - b.time).slice(-Math.max(20, maxPoints || 400));
    }

function normalizeDerivativesPeriod(tf) {
      const periods = { '1m': '5m', '3m': '5m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d' };
      return periods[String(tf || '15m').toLowerCase()] || '5m';
    }

function getDerivativesPeriodMs(tf) {
      const seconds = { '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };
      return (seconds[normalizeDerivativesPeriod(tf)] || 300) * 1000;
    }

async function refreshLiveDerivatives(sym, tf, seq, includeLsr) {
      if (derivativesBusySeqs.has(seq) || seq !== __eqDeps.STATE.loadSeq || sym !== __eqDeps.STATE.symbol || tf !== __eqDeps.STATE.tf) return;
      derivativesBusySeqs.add(seq);
      try {
        const period = normalizeDerivativesPeriod(tf);
        const requests = [
          (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${encodeURIComponent(sym)}`).catch(() => null)
        ];
        if (includeLsr) {
          requests.push((0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(sym)}&period=${period}&limit=8`).catch(() => null));
        }
        const results = await Promise.all(requests);
        if (seq !== __eqDeps.STATE.loadSeq || sym !== __eqDeps.STATE.symbol || tf !== __eqDeps.STATE.tf) return;

        const oi = results[0];
        const lastBar = __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1];
        const px = Number(oi && oi.markPrice) || Number(lastBar && lastBar.close) || 0;
        const oiUnits = Number(oi && oi.openInterest);
        if (Number.isFinite(oiUnits) && oiUnits > 0 && px > 0) {
          const timeMs = Number(oi.time);
          const pointTime = Number.isFinite(timeMs) && timeMs > 0
            ? Math.floor(timeMs / 1000)
            : Math.floor(Date.now() / 1000);
          __eqDeps.STATE.oiPoints = mergeTimedPoints(__eqDeps.STATE.oiPoints, [
            { time: pointTime, value: oiUnits * px }
          ], 500);
        }

        if (includeLsr && Array.isArray(results[1])) {
          lastLsrRefreshTs = Date.now();
          const lsrPoints = results[1].map((row) => ({
            time: Math.floor(Number(row.timestamp) / 1000),
            value: Number(row.longShortRatio)
          })).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value));
          __eqDeps.STATE.lsrPoints = mergeTimedPoints(__eqDeps.STATE.lsrPoints, lsrPoints, 300);
        }

        (0, __eqDeps.scheduleFlowDraw)();
        window.dispatchEvent(new CustomEvent('eq:derivatives-snapshot-updated', {
          detail: { symbol: sym, timeframe: tf, lsrPeriod: period, updatedAt: Date.now() }
        }));
      } catch (_) {
        // A transient REST failure must not erase the last valid derivative samples.
      } finally {
        derivativesBusySeqs.delete(seq);
      }
    }

function startDerivativesRefresh(sym, tf, seq) {
      if (derivativesRefreshTimer) clearInterval(derivativesRefreshTimer);
      derivativesRefreshTimer = null;
      // Current OI snapshot is sampled every 15s. L/S ratio uses Binance's supported
      // period (5m minimum for 1m/3m charts), and refreshes on that same interval.
      const lsrRefreshMs = getDerivativesPeriodMs(tf);
      derivativesRefreshTimer = setInterval(() => {
        if (document.hidden) return;
        const refreshLsr = Date.now() - lastLsrRefreshTs >= lsrRefreshMs;
        refreshLiveDerivatives(sym, tf, seq, refreshLsr);
      }, 15000);
    }

function flushLiveKlineTick() {
      __eqDeps.PERF.wsRaf = 0;
      const bar = __eqDeps.PERF.wsPendingBar;
      const pending = pendingKlineContext;
      __eqDeps.PERF.wsPendingBar = null;
      pendingKlineContext = null;
      if (!bar || !pending || !isCurrentKline(pending.ws, pending.sym, pending.tf) || !__eqDeps.STATE.candleSeries) return;

      __eqDeps.STATE.candleSeries.update(bar);
      __eqDeps.STATE.volumeSeries?.update({
        time: bar.time,
        value: bar.volume,
        color: bar.close >= bar.open ? 'rgba(34, 197, 94, 0.24)' : 'rgba(255, 30, 66, 0.24)'
      });

      const last = __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1];
      if (last && last.time === bar.time) __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1] = bar;
      else if (!last || bar.time > last.time) __eqDeps.STATE.candles.push(bar);

      (0, __eqDeps.scheduleFlowDraw)();
      window.dispatchEvent(new CustomEvent('eq:main-kline-updated', { detail: { time: bar.time, symbol: __eqDeps.STATE.symbol, timeframe: __eqDeps.STATE.tf } }));

      const now = performance.now();
      if (now - __eqDeps.PERF.lastDomTickTs >= 140) {
        __eqDeps.PERF.lastDomTickTs = now;
        (0, __eqDeps.updateHeaderPrice)();
        if (__eqDeps.PERF.lastHoverTime === null) (0, __eqDeps.updateOhlcLegend)(bar);
      }
    }

function setKlineConnectionStatus(state, label, detail) {
      const pill = document.getElementById('chart-connection-status');
      if (!pill) return;
      pill.dataset.state = state;
      const labelNode = pill.querySelector('[data-status-label]');
      if (labelNode) labelNode.textContent = label;
      const description = detail || label;
      pill.title = description;
      pill.setAttribute('aria-label', `WebSocket Binance: ${description}`);
    }

function markKlinePacketReceived(ws) {
      if (__eqDeps.STATE.ws !== ws) return;
      setKlineConnectionStatus('live', 'LIVE', 'WebSocket Binance conectado; último pacote recebido agora.');
      if (klineFreshnessTimer) clearTimeout(klineFreshnessTimer);
      klineFreshnessTimer = setTimeout(() => {
        if (__eqDeps.STATE.ws === ws) {
          setKlineConnectionStatus('stale', 'DADOS ANTIGOS', 'WebSocket aberto, mas sem novos pacotes há mais de 15 segundos.');
        }
      }, 15000);
    }

function scheduleKlineReconnect(sym, tf, isSpotOnly, closedWs) {
      if (__eqDeps.STATE.ws !== closedWs || document.hidden) return;
      if (klineReconnectTimer) clearTimeout(klineReconnectTimer);
      const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(4, klineReconnectAttempts++)));
      setKlineConnectionStatus('offline', 'RECONEXÃO', `Feed interrompido; nova tentativa em ${Math.ceil(delay / 1000)}s.`);
      klineReconnectTimer = setTimeout(() => {
        klineReconnectTimer = null;
        if (__eqDeps.STATE.ws === closedWs && __eqDeps.STATE.symbol === sym && __eqDeps.STATE.tf === tf) {
          connectLiveKlineWs(sym, tf, isSpotOnly);
        }
      }, delay);
    }

function connectLiveKlineWs(sym, tf, isSpotOnly = false) {
      if (klineFreshnessTimer) { clearTimeout(klineFreshnessTimer); klineFreshnessTimer = null; }
      if (klineReconnectTimer) { clearTimeout(klineReconnectTimer); klineReconnectTimer = null; }
      if (!onlineReconnectBound && typeof window !== 'undefined') {
        onlineReconnectBound = true;
        window.addEventListener('online', () => {
          const current = __eqDeps.STATE.ws;
          if (current && current.readyState === WebSocket.OPEN) return;
          if (__eqDeps.STATE.symbol && __eqDeps.STATE.tf) connectLiveKlineWs(__eqDeps.STATE.symbol, __eqDeps.STATE.tf, __eqDeps.STATE.wsIsSpot);
        });
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden && __eqDeps.STATE.ws && __eqDeps.STATE.ws.readyState >= WebSocket.CLOSING) {
            connectLiveKlineWs(__eqDeps.STATE.symbol, __eqDeps.STATE.tf, __eqDeps.STATE.wsIsSpot);
          }
        });
      }
      if (__eqDeps.STATE.ws) {
        try { __eqDeps.STATE.ws.close(); } catch (_) {}
        __eqDeps.STATE.ws = null;
      }
      __eqDeps.STATE.wsIsSpot = isSpotOnly;
      setKlineConnectionStatus('connecting', 'CONECTANDO', `Conectando ao WebSocket Binance para ${sym} ${tf.toUpperCase()}.`);
      const baseWs = isSpotOnly ? 'wss://stream.binance.com:9443/ws' : 'wss://fstream.binance.com/market/ws';
      try {
        const ws = new WebSocket(`${baseWs}/${sym.toLowerCase()}@kline_${tf}`);
        __eqDeps.STATE.ws = ws;
        ws.onopen = () => {
          if (__eqDeps.STATE.ws === ws) {
            klineReconnectAttempts = 0;
            setKlineConnectionStatus('connected', 'CONECTADO', 'WebSocket Binance aberto; atualizações de candle via stream.');
          }
        };
        ws.onmessage = (ev) => {
          try {
            if (!isCurrentKline(ws, sym, tf)) return;
            const k = JSON.parse(ev.data)?.k;
            if (!k || (k.s && k.s !== sym) || (k.i && k.i !== tf)) return;
            const barTime = Math.floor(Number(k.t) / 1000);
            const open = Number(k.o), high = Number(k.h), low = Number(k.l), close = Number(k.c);
            if (!Number.isFinite(barTime) || ![open, high, low, close].every(Number.isFinite) || !close) return;
            markKlinePacketReceived(ws);
            const observedTaker = k.Q == null || String(k.Q).trim() === '' ? NaN : Number(k.Q);
            pendingKlineContext = { ws, sym, tf };
            __eqDeps.PERF.wsPendingBar = {
              time: barTime,
              open,
              high,
              low,
              close,
              volume: parseFloat(k.q) || parseFloat(k.v) * parseFloat(k.c),
              trades: Number(k.n) || 0,
              takerBuyVol: Number.isFinite(observedTaker) && observedTaker >= 0 ? observedTaker : (parseFloat(k.q) || 0) * 0.5
            };
            if (!__eqDeps.PERF.wsRaf) __eqDeps.PERF.wsRaf = requestAnimationFrame(__eqDeps.flushLiveKlineTick);
          } catch (_) {}
        };
        ws.onerror = () => {
          if (__eqDeps.STATE.ws === ws) setKlineConnectionStatus('error', 'INSTÁVEL', 'Erro no WebSocket Binance; aguardando fechamento para reconectar.');
        };
        ws.onclose = () => {
          if (__eqDeps.STATE.ws === ws) {
            if (klineFreshnessTimer) { clearTimeout(klineFreshnessTimer); klineFreshnessTimer = null; }
            setKlineConnectionStatus('offline', 'OFFLINE', 'WebSocket Binance desconectado.');
            scheduleKlineReconnect(sym, tf, isSpotOnly, ws);
          }
        };
      } catch (err) {
        setKlineConnectionStatus('error', 'INDISPONÍVEL', `Não foi possível abrir o WebSocket Binance: ${err.message || err}`);
        scheduleKlineReconnect(sym, tf, isSpotOnly, __eqDeps.STATE.ws);
      }
    }

async function loadAllData() {
      const seq = ++__eqDeps.STATE.loadSeq;
      __eqDeps.STATE.paperEntryMarket = null;
      if (__eqDeps.STATE.paperEntryFeed) (0, __eqDeps.applyChartMarkers)();
      if (depthContextSymbol && depthContextSymbol !== __eqDeps.STATE.symbol) {
        (0, __eqDeps.disconnectLiveLiquidityDepth)();
        depthContextSymbol = '';
      }
      // Close the previous symbol/timeframe feed immediately: an old socket must never
      // write ticks into the new chart while its REST snapshot is still loading.
      if (klineFreshnessTimer) { clearTimeout(klineFreshnessTimer); klineFreshnessTimer = null; }
      if (klineReconnectTimer) { clearTimeout(klineReconnectTimer); klineReconnectTimer = null; }
      if (__eqDeps.STATE.ws) {
        const previousWs = __eqDeps.STATE.ws;
        __eqDeps.STATE.ws = null;
        try { previousWs.close(); } catch (_) {}
      }
      if (__eqDeps.PERF.wsRaf) {
        cancelAnimationFrame(__eqDeps.PERF.wsRaf);
        __eqDeps.PERF.wsRaf = 0;
      }
      __eqDeps.PERF.wsPendingBar = null;
      pendingKlineContext = null;
      if (derivativesRefreshTimer) { clearInterval(derivativesRefreshTimer); derivativesRefreshTimer = null; }
      if (__eqDeps.STATE.abortCtrl) { try { __eqDeps.STATE.abortCtrl.abort(); } catch (_) {} }
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      __eqDeps.STATE.abortCtrl = ctrl;
      const sig = ctrl?.signal;

      const sym = __eqDeps.STATE.symbol, tf = __eqDeps.STATE.tf;
      const inp = document.getElementById('sym-input');
      if (inp) inp.value = sym;

      try {
        localStorage.setItem('eq_tv_last_sym', sym);
        if (window.location.protocol.startsWith('http')) {
          const u = new URL(window.location.href);
          u.searchParams.set('symbol', sym);
          window.history.replaceState(null, '', u.toString());
        }
      } catch (_) {}

      (0, __eqDeps.setLoading)(true, `Carregando ${sym} (${tf.toUpperCase()})...`);
      const derivPeriod = normalizeDerivativesPeriod(tf);

      let [klRaw, btcRaw, oiRaw, lsrRaw, fundObj, oiNowRaw] = await Promise.all([
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${__eqDeps.STATE.candleLimit}`, sig),
        sym === 'BTCUSDT' ? Promise.resolve(null) : (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${__eqDeps.STATE.candleLimit}`, sig),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=200`, sig),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=200`, sig),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}`, sig),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${sym}`, sig)
      ]);
      if (seq !== __eqDeps.STATE.loadSeq) return;

      let isSpotOnly = false;
      if (!Array.isArray(klRaw) || klRaw.length < 15) {
        klRaw = await (0, __eqDeps.fetchJson)(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${__eqDeps.STATE.candleLimit}`, sig);
        isSpotOnly = true;
      }
      if (seq !== __eqDeps.STATE.loadSeq) return;

      if (!Array.isArray(klRaw) || klRaw.length < 15) {
        (0, __eqDeps.setLoading)(false);
        (0, __eqDeps.showToast)(`⚠️ Par ${sym} não encontrado na Binance.`, 'err');
        return;
      }

      __eqDeps.STATE.candles = (0, __eqDeps.sanitizeSeriesData)(klRaw.map(__eqDeps.mapKline));
      window.__EQ_MAIN_CANDLES__ = __eqDeps.STATE.candles;
      __eqDeps.STATE.btcCandles = sym === 'BTCUSDT'
        ? __eqDeps.STATE.candles
        : (Array.isArray(btcRaw) ? (0, __eqDeps.sanitizeSeriesData)(btcRaw.map(__eqDeps.mapKline)) : []);

      const oiPriceRef = Number(fundObj && fundObj.markPrice) || Number(__eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1]?.close) || 0;
      __eqDeps.STATE.oiPoints = Array.isArray(oiRaw)
        ? (0, __eqDeps.sanitizeSeriesData)(oiRaw.map((x) => {
            const valueUsd = Number(x.sumOpenInterestValue) || (Number(x.sumOpenInterest) * oiPriceRef);
            return { time: Math.floor(Number(x.timestamp) / 1000), value: valueUsd };
          }).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value) && p.value > 0))
        : [];
      const currentOiUnits = Number(oiNowRaw && oiNowRaw.openInterest);
      if (Number.isFinite(currentOiUnits) && currentOiUnits > 0 && oiPriceRef > 0) {
        __eqDeps.STATE.oiPoints = mergeTimedPoints(__eqDeps.STATE.oiPoints, [
          { time: Math.floor((Number(oiNowRaw.time) || Date.now()) / 1000), value: currentOiUnits * oiPriceRef }
        ], 500);
      }
      const initialLsrPoints = Array.isArray(lsrRaw)
        ? (0, __eqDeps.sanitizeSeriesData)(lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value)))
        : [];
      __eqDeps.STATE.lsrPoints = initialLsrPoints;
      lastLsrRefreshTs = initialLsrPoints.length ? Date.now() : Date.now() - getDerivativesPeriodMs(tf);
      __eqDeps.STATE.fundingRate = (fundObj && fundObj.lastFundingRate !== undefined) ? parseFloat(fundObj.lastFundingRate) : null;
      startDerivativesRefresh(sym, tf, seq);

      if (__eqDeps.STATE.candleSeries) {
        __eqDeps.STATE.candleSeries.setData(__eqDeps.STATE.candles);
        __eqDeps.STATE.volumeSeries?.setData(__eqDeps.STATE.candles.map((b) => ({
          time: b.time,
          value: b.volume,
          color: b.close >= b.open ? 'rgba(34, 197, 94, 0.24)' : 'rgba(255, 30, 66, 0.24)'
        })));
        __eqDeps.STATE.chart.timeScale().fitContent();
      }

      __eqDeps.STATE.paperEntryMarket = {
        symbol: sym, tf, market: isSpotOnly ? 'BINANCE_SPOT' : 'BINANCE_USDM'
      };
      if (__eqDeps.STATE.paperEntryFeed) {
        (0, __eqDeps.applyChartMarkers)();
        void __eqDeps.STATE.paperEntryFeed.refresh();
      }

      const lastBar = __eqDeps.STATE.candles[__eqDeps.STATE.candles.length - 1];
      __eqDeps.PERF.lastHoverTime = null;
      (0, __eqDeps.updateOhlcLegend)(lastBar);
      (0, __eqDeps.updateHeaderPrice)();
      (0, __eqDeps.renderEmaOverlay)();
      (0, __eqDeps.connectLiveKlineWs)(sym, tf, isSpotOnly);
      (0, __eqDeps.setLoading)(false);

      requestAnimationFrame(async () => {
        if (seq !== __eqDeps.STATE.loadSeq) return;
        (0, __eqDeps.checkBtcRelativeStrength)();

        const tlRows = __eqDeps.STATE.timelineMap[sym] || window.EncryptosCloudSync?.getCoinTimeline?.(sym) || [];
        if (tlRows.length) __eqDeps.STATE.timelineMap[sym] = tlRows;
        const tlBadge = document.getElementById('tl-count-badge');
        if (tlBadge) tlBadge.textContent = `(${(__eqDeps.STATE.timelineMap[sym] || []).length}m)`;

        window.EncryptosCloudSync?.pullCoinFromCloud?.(sym).catch(() => {});
        window.dispatchEvent(new CustomEvent('eq10:request-coin-timeline', { detail: { symbol: sym } }));

        (0, __eqDeps.computeCandleIndicatorSeries)();
        (0, __eqDeps.computeTimelineFlipMarkers)();
        (0, __eqDeps.renderEassetsChartOverlay)();
        (0, __eqDeps.renderIndicatorSubPanes)();
        (0, __eqDeps.renderWyckoffOverlay)();
        (0, __eqDeps.scheduleFlowDraw)();

        const baseWalls = await (0, __eqDeps.fetchMultiExchangeLiquidity)(sym, lastBar.close, sig);
        if (seq !== __eqDeps.STATE.loadSeq) return;
        if (!isSpotOnly) {
          depthContextSymbol = sym;
          (0, __eqDeps.connectLiveLiquidityDepth)(sym);
        } else {
          depthContextSymbol = '';
          (0, __eqDeps.disconnectLiveLiquidityDepth)();
          __eqDeps.STATE.liquidityDepthStatus = 'spot-fallback';
        }
        __eqDeps.STATE.walls = (0, __eqDeps.mergeCoinGlassWalls)(baseWalls, __eqDeps.STATE.cgPack);
        (0, __eqDeps.renderLiquidityOverlay)();

        if (__eqDeps.STATE.aiAnalyzed && __eqDeps.STATE.showAi) (0, __eqDeps.runAiAnalysis)(false);
        else { (0, __eqDeps.clearAiPriceLines)(); (0, __eqDeps.renderAiSidebar)(); }

        window.dispatchEvent(new CustomEvent('eq:main-candles-updated'));
        window.dispatchEvent(new CustomEvent('eq:chart-context-updated'));
      });
    }

function changeSymbol(newSym) {
      const clean = (0, __eqDeps.normSym)(newSym);
      if (!clean) return;
      __eqDeps.STATE.symbol = clean;
      __eqDeps.STATE.aiAnalyzed = false;
      __eqDeps.STATE.aiSignals = [];
      __eqDeps.STATE.aiRefinementReport = null;
      __eqDeps.STATE.mlSelectedTime = null;
      document.getElementById('ai-verdict-pill')?.classList.add('hidden');
      document.getElementById('hdr-cg-badge')?.classList.add('hidden');
      (0, __eqDeps.syncAiToggleButton)();
      (0, __eqDeps.loadAllData)();
    }

function changeTimeframe(newTf) {
      __eqDeps.STATE.tf = String(newTf || '15m').toLowerCase();
      document.querySelectorAll('#tf-bar button[data-tf]').forEach((btn) => {
        const on = btn.getAttribute('data-tf') === __eqDeps.STATE.tf;
        btn.className = on
          ? 'px-2 rounded font-extrabold bg-white text-[#050506] shadow-sm transition'
          : 'px-2 rounded font-medium text-[#8a8a95] hover:text-white transition';
      });
      return (0, __eqDeps.loadAllData)();
    }

    return { flushLiveKlineTick, connectLiveKlineWs, loadAllData, changeSymbol, changeTimeframe };
  };
})(window);

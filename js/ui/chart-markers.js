(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartMarkers = function (__eqDeps) {

function computeTimelineFlipMarkers() {
      __eqDeps.STATE.flipMarkers = [];
      const c = __eqDeps.STATE.candles;
      const cs = __eqDeps.STATE.computedSeries;
      if (!c || c.length < 15 || !cs || !cs.exp) return;

      const toValMap = (arr) => {
        const m = new Map();
        for (const p of arr || []) m.set(p.time, p.value);
        return m;
      };
      const emaMap = toValMap(cs.ema_trend?.data);
      const rsiMap = toValMap(cs.rsi?.data);
      const tpsMap = toValMap(cs.trades_second?.data);
      const trdLvlMap = toValMap(cs.trades_level?.data);
      const expMap = toValMap(cs.exp?.data);
      const expBtcMap = toValMap(cs.exp_btc?.data);
      const oiMap = toValMap(cs.oi?.data);
      const lsrMap = toValMap(cs.lsr?.data);

      const tlRows = __eqDeps.STATE.timelineMap[__eqDeps.STATE.symbol] || [];
      const tlByMin = new Map();
      for (const r of tlRows) {
        if (r && Number.isFinite(r.time)) tlByMin.set(Math.floor(r.time / 60) * 60, r);
      }

      const flips = [];
      let lastFlipIdx = -8;

      for (let i = 8; i < c.length; i++) {
        if (i - lastFlipIdx < 5) continue;
        const bar = c[i];
        const minKey = Math.floor(bar.time / 60) * 60;
        const tlCur = tlByMin.get(minKey);

        const emaNow = tlCur?.emaDir !== undefined ? tlCur.emaDir * 4 : (emaMap.get(bar.time) ?? 0);
        const rsiNow = tlCur?.rsi ?? rsiMap.get(bar.time) ?? 50;
        const tpsNow = tlCur?.tps ?? tpsMap.get(bar.time) ?? 0;
        const trdLvl = tlCur?.trdLvl ?? trdLvlMap.get(bar.time) ?? 0;
        const expNow = tlCur?.exp ?? expMap.get(bar.time) ?? 0;
        const expBtcNow = tlCur?.expBtc ?? expBtcMap.get(bar.time) ?? 0;

        let prevTpsSum = 0, wasQuietOrNegative = false, wasBullishBefore = false;
        for (let k = i - 6; k < i; k++) {
          const pk = Math.floor(c[k].time / 60) * 60;
          const tlk = tlByMin.get(pk);
          prevTpsSum += tlk?.tps ?? tpsMap.get(c[k].time) ?? 0;
          const ek = tlk?.exp ?? expMap.get(c[k].time) ?? 0;
          const ebk = tlk?.expBtc ?? expBtcMap.get(c[k].time) ?? 0;
          if (ek <= 1.2 || (__eqDeps.STATE.symbol !== 'BTCUSDT' && ebk <= 1.2)) wasQuietOrNegative = true;
          if (ek >= -1.2 || (__eqDeps.STATE.symbol !== 'BTCUSDT' && ebk >= -1.2)) wasBullishBefore = true;
        }

        const avgPrevTps = Math.max(0.2, prevTpsSum / 6);
        const tpsJump = tpsNow / avgPrevTps;
        const hftBurst = trdLvl >= 1 || tpsJump >= 1.35;

        const oiNow = oiMap.get(bar.time), oiPrev = oiMap.get(c[i - 3].time);
        const lsrNow = lsrMap.get(bar.time), lsrPrev = lsrMap.get(c[i - 3].time);
        const oiOk = (oiNow && oiPrev) ? oiNow >= oiPrev * 0.9995 : true;
        const lsrOk = (lsrNow && lsrPrev) ? lsrNow <= lsrPrev * 1.001 : true;
        const relBullOk = __eqDeps.STATE.symbol === 'BTCUSDT' ? expNow > 0 : (expBtcNow > 0);
        const relBearOk = __eqDeps.STATE.symbol === 'BTCUSDT' ? expNow < 0 : (expBtcNow < 0);

        const bullTransition =
          wasQuietOrNegative && expNow > 0 && relBullOk && hftBurst && oiOk && lsrOk &&
          rsiNow >= 52 && rsiNow <= 74 && bar.close > bar.open &&
          (emaNow >= 0 || (expNow >= 4 && expBtcNow >= 2));

        const bearTransition =
          wasBullishBefore && expNow < 0 && relBearOk && hftBurst &&
          rsiNow <= 48 && rsiNow >= 26 && bar.close < bar.open &&
          (emaNow <= 0 || (expNow <= -4 && expBtcNow <= -2));

        if (bullTransition) {
          lastFlipIdx = i;
          flips.push({
            time: bar.time, side: 'LONG', price: bar.close, tps: tpsNow, tpsJump, exp: expNow, expBtc: expBtcNow, rsi: rsiNow,
            position: 'belowBar', color: '#00ff88', shape: 'arrowUp',
            text: `🚀 IGNIÇÃO ▲ (${tpsJump.toFixed(1)}x)${tlCur ? ' [TL]' : ''}`
          });
        } else if (bearTransition) {
          lastFlipIdx = i;
          flips.push({
            time: bar.time, side: 'SHORT', price: bar.close, tps: tpsNow, tpsJump, exp: expNow, expBtc: expBtcNow, rsi: rsiNow,
            position: 'aboveBar', color: '#ff1e42', shape: 'arrowDown',
            text: `🩸 FLUSH ▼ (${tpsJump.toFixed(1)}x)${tlCur ? ' [TL]' : ''}`
          });
        }
      }
      __eqDeps.STATE.flipMarkers = flips.slice(-28);
    }

function applyChartMarkers() {
      if (!__eqDeps.STATE.candleSeries) return;
      const combined = [];
      if (__eqDeps.STATE.showWyckoff && __eqDeps.STATE.markers.length) combined.push(...__eqDeps.STATE.markers);
      if (__eqDeps.STATE.showFlip1m && __eqDeps.STATE.flipMarkers.length) combined.push(...__eqDeps.STATE.flipMarkers);

      if (__eqDeps.STATE.aiAnalyzed && __eqDeps.STATE.showAi && __eqDeps.STATE.aiSignals.length) {
        const icon = __eqDeps.STATE.aiCurrent?.isRefined ? '🧬' : '🚀';
        for (const sig of __eqDeps.STATE.aiSignals) {
          const tag = sig.outcome === 'WIN' ? '✅' : sig.outcome === 'BE' ? '🛡️' : sig.outcome === 'LOSS' ? '✕' : '🌊';
          combined.push({
            time: sig.time,
            position: sig.side === 'LONG' ? 'belowBar' : 'aboveBar',
            color: sig.outcome === 'BE' ? '#9ca3af' : (sig.side === 'LONG' ? '#00ff88' : '#ff1e42'),
            shape: sig.side === 'LONG' ? 'arrowUp' : 'arrowDown',
            text: `${icon}${sig.side === 'LONG' ? 'L' : 'S'} ${sig.setupTag || 'IGN'} ${tag}`
          });
          if (sig.exitTime && sig.outcome !== 'OPEN' && sig.exitTime !== sig.time) {
            const pctTxt = `${sig.resultPct >= 0 ? '+' : ''}${sig.resultPct.toFixed(1)}%`;
            combined.push({
              time: sig.exitTime,
              position: sig.side === 'LONG' ? 'aboveBar' : 'belowBar',
              color: sig.outcome === 'WIN' ? '#00ff88' : sig.outcome === 'BE' ? '#9ca3af' : '#ff1e42',
              shape: 'circle',
              text: sig.outcome === 'WIN' ? `🏁 SURF ${pctTxt}` : (sig.outcome === 'BE' ? `🛡️ BE ${pctTxt}` : `🛑 ${pctTxt}`)
            });
          }
        }
      }

      if (__eqDeps.STATE.glueToCandles && __eqDeps.STATE.computedSeries) {
        const hftArr = __eqDeps.STATE.eassetsToggles.trades_level ? (__eqDeps.STATE.computedSeries.trades_level?.data || []) : [];
        const usedT = new Set(combined.map((m) => m.time));
        for (let i = Math.max(0, hftArr.length - 60); i < hftArr.length; i++) {
          const h = hftArr[i];
          if (h && h.value >= 3 && !usedT.has(h.time)) {
            usedT.add(h.time);
            combined.push({ time: h.time, position: 'aboveBar', color: '#f97316', shape: 'circle', text: `HFT${h.value}` });
          }
        }
      }

      if (__eqDeps.STATE.mlSelectedTime) {
        combined.push({ time: __eqDeps.STATE.mlSelectedTime, position: 'aboveBar', color: '#e4e4e7', shape: 'arrowDown', text: '🧬 VELA ML' });
      }

      if (!__eqDeps.STATE.candleSeries.__origSetMarkers && Array.isArray(window.__EQ_EXTRA_NEURAL_MARKERS__)) {
        combined.push(...window.__EQ_EXTRA_NEURAL_MARKERS__);
      }
      const isCompactMobile = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;
      if ((!isCompactMobile || __eqDeps.STATE.showWyckoff) && Array.isArray(window.__EQ_WYCKOFF_LIQ_MARKERS__)) {
        combined.push(...window.__EQ_WYCKOFF_LIQ_MARKERS__);
      }

      combined.push(...(__eqDeps.STATE.paperEntryFeed?.markers() || []));
      const validMarkers = combined.filter((m) => m && Number.isFinite(m.time));
      validMarkers.sort((a, b) => a.time - b.time);
      window.__EQ_ACTIVE_CHART_MARKERS__ = validMarkers;
      __eqDeps.STATE.candleSeries.setMarkers(validMarkers);
    }

function clearAiPriceLines() {
      if (!__eqDeps.STATE.candleSeries || !__eqDeps.STATE.aiLines.length) return;
      __eqDeps.STATE.aiLines.forEach((l) => { try { __eqDeps.STATE.candleSeries.removePriceLine(l); } catch (_) {} });
      __eqDeps.STATE.aiLines = [];
    }

function plotCustomPlanLines(plan, isLive = false, decisionZone = null) {
      (0, __eqDeps.clearAiPriceLines)();
      if (!__eqDeps.STATE.candleSeries || !plan || !Number.isFinite(plan.entry)) return;

      if (decisionZone && decisionZone.boxHigh && decisionZone.boxLow && (decisionZone.inBox || decisionZone.releaseUp || decisionZone.releaseDown)) {
        __eqDeps.STATE.aiLines.push(
          __eqDeps.STATE.candleSeries.createPriceLine({
            price: decisionZone.boxHigh, color: '#f97316', lineWidth: 1,
            lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true,
            title: `📦 TETO R${decisionZone.maxRangeLvl || 4}`
          }),
          __eqDeps.STATE.candleSeries.createPriceLine({
            price: decisionZone.boxLow, color: '#f97316', lineWidth: 1,
            lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true,
            title: `📦 BASE R${decisionZone.maxRangeLvl || 4}`
          })
        );
      }

      __eqDeps.STATE.aiLines.push(
        __eqDeps.STATE.candleSeries.createPriceLine({
          price: plan.entry,
          color: plan.side === 'LONG' ? '#00ff88' : '#ff1e42',
          lineWidth: isLive ? 2 : 1,
          lineStyle: isLive ? window.LightweightCharts.LineStyle.Solid : window.LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${isLive ? '🚀 ENTRADA' : '⏳ GATILHO'} ${plan.side || 'LONG'}`
        })
      );
      if (Number.isFinite(plan.stop)) {
        __eqDeps.STATE.aiLines.push(__eqDeps.STATE.candleSeries.createPriceLine({
          price: plan.stop, color: '#ff1e42', lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true,
          title: `🛑 STOP (${plan.stopLabel || 'Estrut.'})`
        }));
      }
      if (Number.isFinite(plan.liq1)) {
        __eqDeps.STATE.aiLines.push(__eqDeps.STATE.candleSeries.createPriceLine({
          price: plan.liq1, color: '#22c55e', lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dotted, axisLabelVisible: true,
          title: `🛡️ ${plan.liq1Label || 'LIQ 1 (0 a 0 / BE)'}`
        }));
      }
      if (Number.isFinite(plan.liq2)) {
        __eqDeps.STATE.aiLines.push(__eqDeps.STATE.candleSeries.createPriceLine({
          price: plan.liq2, color: '#f97316', lineWidth: 1,
          lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true,
          title: `🧲 LIQ 2 (${plan.liq2Label || 'Pool'})`
        }));
      }
      if (Number.isFinite(plan.target)) {
        __eqDeps.STATE.aiLines.push(__eqDeps.STATE.candleSeries.createPriceLine({
          price: plan.target, color: '#00ff88', lineWidth: 1.5,
          lineStyle: window.LightweightCharts.LineStyle.Dashed, axisLabelVisible: true,
          title: `🌊 SURF MÁX (${plan.rrLabel || 'Onda'})`
        }));
      }
    }

    return { computeTimelineFlipMarkers, applyChartMarkers, clearAiPriceLines, plotCustomPlanLines };
  };
})(window);

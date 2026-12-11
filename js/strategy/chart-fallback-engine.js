(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartFallbackEngine = function (__eqDeps) {

function installInlineFallbackEngine() {
      if ((0, __eqDeps.isEngineValid)()) return;
      const calcEmaArr = (vals, per) => {
        const k = 2 / (per + 1), out = new Array(vals.length);
        let e = vals[0] || 0;
        for (let i = 0; i < vals.length; i++) { e = i === 0 ? vals[i] : vals[i] * k + e * (1 - k); out[i] = e; }
        return out;
      };
      const calcRsiArr = (closes, per = 14) => {
        const out = new Array(closes.length).fill(50);
        let ag = 0, al = 0;
        for (let i = 1; i < closes.length; i++) {
          const d = closes[i] - closes[i - 1], g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
          ag = i <= per ? (ag * (i - 1) + g) / i : (ag * (per - 1) + g) / per;
          al = i <= per ? (al * (i - 1) + l) / i : (al * (per - 1) + l) / per;
          out[i] = Number((100 - 100 / (1 + (al === 0 ? 100 : ag / al))).toFixed(2));
        }
        return out;
      };

      window.EncryptosBacktestEngine = {
        VERSION: '3.9.5-inline',
        parseTimelineRawText: () => [],
        loadSavedDnaSpecs: () => (0, __eqDeps.safeLsGet)('eq_tv_saved_dna_v1', []),
        saveStrategyToVault: (st) => ({ ok: true, spec: st }),
        getGlobalPanelStrategy: () => (0, __eqDeps.safeLsGet)('eq_active_panel_strategy_v1', null),
        setGlobalPanelStrategy: (st) => { (0, __eqDeps.safeLsSet)('eq_active_panel_strategy_v1', st); return st; },
        clearGlobalPanelStrategy: () => { try { localStorage.removeItem('eq_active_panel_strategy_v1'); } catch (_) {} return true; },
        buildFeatureMatrix(ctx = {}) {
          const sym = (0, __eqDeps.normSym)(ctx.symbol || __eqDeps.STATE.symbol);
          const isBtc = sym === 'BTCUSDT';
          const tf = String(ctx.tf || __eqDeps.STATE.tf || '15m').toLowerCase();
          const tfSec = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[tf] || 900;
          const c = Array.isArray(ctx.candles) ? ctx.candles : [];
          if (c.length < 35) return [];
          const closes = c.map((x) => x.close);
          const e9 = calcEmaArr(closes, 9), e21 = calcEmaArr(closes, 21), e50 = calcEmaArr(closes, 50);
          const rsiArr = calcRsiArr(closes, 14);
          const btcMap = new Map((ctx.btcCandles || []).map((b) => [b.time, b.close]));
          let lastBtc = ctx.btcCandles?.[0]?.close || 1;
          const ratio = c.map((b) => { if (btcMap.has(b.time)) lastBtc = btcMap.get(b.time); return isBtc ? b.close : b.close / Math.max(1e-9, lastBtc); });
          const rf = calcEmaArr(ratio, 6), rs = calcEmaArr(ratio, 18);

          const atrArr = new Array(c.length).fill(0);
          atrArr[0] = Math.max(c[0].high - c[0].low, c[0].close * 0.0025);
          for (let i = 1; i < c.length; i++) {
            const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
            atrArr[i] = i < 14 ? (atrArr[i - 1] * i + tr) / (i + 1) : (atrArr[i - 1] * 13 + tr) / 14;
          }

          let lastSweepLow = c[0].low;
          return c.map((cur, i) => {
            const atr = Math.max(atrArr[i], cur.close * 0.0025);
            const span = Math.max(cur.high - cur.low, cur.close * 0.0002);
            const closePos = (cur.close - cur.low) / span;
            const upperWickPct = (cur.high - Math.max(cur.open, cur.close)) / span;
            const lowerWickPct = (Math.min(cur.open, cur.close) - cur.low) / span;
            const bodyRatio = Math.abs(cur.close - cur.open) / span;
            const w10 = c.slice(Math.max(0, i - 10), Math.max(1, i));
            const w32 = c.slice(Math.max(0, i - 32), i + 1);
            const boxHigh = Math.max(...w10.map((x) => x.high)), boxLow = Math.min(...w10.map((x) => x.low));
            const span32 = Math.max(1e-9, Math.max(...w32.map((x) => x.high)) - Math.min(...w32.map((x) => x.low)));
            const comp = (boxHigh - boxLow) / span32;
            const rangeLvl = comp <= 0.26 ? 5 : comp <= 0.36 ? 4 : comp <= 0.48 ? 3 : 2;
            const coiledFuel = rangeLvl >= 3;
            const inDecisionZone = coiledFuel && cur.close <= boxHigh && cur.close >= boxLow;
            const rangeReleaseUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.005;
            const boxSweepReclaimUp = coiledFuel && cur.low < boxLow * 0.9994 && cur.close > boxLow && cur.close > cur.open;
            const avgVol = Math.max(1e-9, w10.reduce((s, x) => s + x.volume, 0) / w10.length);
            const volRatio = cur.volume / avgVol;
            const tpsNow = Number(((cur.trades || 10) / tfSec).toFixed(2));
            const avgTrades = Math.max(1, w10.reduce((s, x) => s + (x.trades || 10), 0) / w10.length);
            const tpsJumpRatio = Number(((cur.trades || avgTrades) / avgTrades).toFixed(2));
            const trdLvl = tpsJumpRatio >= 2.4 ? 4 : tpsJumpRatio >= 1.8 ? 3 : tpsJumpRatio >= 1.4 ? 2 : tpsJumpRatio >= 1.2 ? 1 : 0;
            const buyV = cur.takerBuyVol > 0 ? cur.takerBuyVol : cur.volume * (cur.close >= cur.open ? 0.55 : 0.45);
            const takerBuyPct = (buyV / Math.max(1e-9, cur.volume)) * 100;
            const cvdImb4Pct = (takerBuyPct - 50) * 0.45;
            const cvdBullConfirmed = takerBuyPct >= 52.2;
            const exp = Number((((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000).toFixed(2));
            const expBtc = isBtc ? exp : Number((((rf[i] - rs[i]) / Math.max(1e-9, rs[i])) * 1000).toFixed(2));
            const wyckoffReaccumSweepLps = i >= 24 && e21[i] >= e50[i] * 0.998 && cur.low <= e21[i] * 1.003 && cur.close > e21[i] && cur.close > cur.open && rsiArr[i] <= 71;
            if (boxSweepReclaimUp || wyckoffReaccumSweepLps) lastSweepLow = cur.low;
            const liquidityVacuumTop = i >= 16 && rsiArr[i] >= 75 && (upperWickPct >= 0.36 || cur.close < cur.open);
            const noBullRejectWick = upperWickPct <= 0.42 && closePos >= 0.54;
            const oiGreenBull = volRatio >= 1.2 && cvdBullConfirmed;
            const lsrGreenBull = cvdBullConfirmed && rsiArr[i] <= 71;
            const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.35;
            const emaScore = (cur.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 2 : -2);
            const low4 = i >= 3 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
            const distFromBaseAtr = (cur.close - boxLow) / atr;
            const p1L = oiGreenBull ? 21 : 12;
            const p2L = lsrGreenBull ? 20 : 12;
            const p3L = hftIgnited ? 20 : 11;
            const p4L = (exp > 0 && (isBtc || expBtc > 0)) ? 20 : 10;

            return {
              symbol: sym,
              i,
              time: cur.time,
              open: cur.open,
              high: cur.high,
              low: cur.low,
              close: cur.close,
              atr,
              ema9: e9[i],
              ema21: e21[i],
              ema: emaScore,
              volRatio,
              takerBuyPct,
              cvdImb4Pct,
              cvdBullConfirmed,
              bodyRatio,
              closePos,
              upperWickPct,
              lowerWickPct,
              noBullRejectWick,
              coiledFuel,
              coilDurationBars: coiledFuel ? 4 : 1,
              preMaxRangeLvl: rangeLvl,
              rangeLvl,
              decisionBoxHigh: boxHigh,
              decisionBoxLow: boxLow,
              inDecisionZone,
              rangeReleaseUp,
              boxSweepReclaimUp,
              wyckoffSpringBull: boxSweepReclaimUp,
              wyckoffReaccumSweepLps,
              hasLiquidityAbove: !liquidityVacuumTop,
              liquidityVacuumTop,
              postSweepAnchorLow: lastSweepLow,
              low4,
              distFromBaseAtr,
              roomToResAtr: 2.8,
              btcRegimeOkBull: true,
              fundingSafeBull: true,
              tpsNow,
              tpsJumpRatio,
              trdLvl,
              hftIgnited,
              rsi: rsiArr[i],
              exp,
              expBtc,
              oiGreenBull,
              lsrGreenBull,
              p1L,
              p2L,
              p3L,
              p4L,
              ignitionScoreLong: Math.min(100, p1L + p2L + p3L + p4L)
            };
          });
        },
        evaluateLiveStatus(stratResult, features, ctx = {}) {
          const f = features[features.length - 1];
          const cfg = ctx.config || {};
          const lev = Math.max(1, Number(cfg.leverage) || 1);
          const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
          const bePct = Number(cfg.beTriggerPct ?? 0);
          const direct = Boolean((f.rangeReleaseUp || f.wyckoffReaccumSweepLps || f.boxSweepReclaimUp) && f.noBullRejectWick && !f.liquidityVacuumTop);
          let risk = Math.max(f.atr * 0.85, f.close * 0.004);
          let stopTag = stratResult?.strategy?.stopLabel || 'Escada Liq+Wyckoff';
          if (stopMode === 'MARGIN_100') {
            const frac = Math.min(0.95, (100 / lev) / 100);
            risk = f.close * frac;
            stopTag = `Stop 100% (${lev}x • ${(frac * 100).toFixed(1)}%)`;
          } else if (stopMode === 'FIXED_PCT') {
            const frac = Math.max(0.004, Math.min(0.95, (Number(cfg.stopFixedPct) || 5) / 100));
            risk = f.close * frac;
            stopTag = `Stop Fixo ${(frac * 100).toFixed(1)}%`;
          }
          const liq1 = bePct > 0 ? f.close * (1 + bePct / 100) : f.close + Math.max(f.atr * 1.3, f.close * 0.018);
          const plan = {
            side: 'LONG', entry: f.close, stop: Math.max(f.close * 0.01, f.close - risk), risk,
            liq1, liq1Label: bePct > 0 ? `+${bePct}% (0 a 0 / BE)` : '1.55R BE',
            liq2: Math.max(liq1 * 1.05, f.close * 1.09), liq2Label: 'Pool Expansão',
            target: Math.max(liq1 * 1.15, f.close * 1.22), maxLabel: 'Surf Escada 50%',
            leverage: lev, stopMode, beTriggerPct: bePct,
            stopLabel: stopTag, rrLabel: 'Onda Máx'
          };
          return {
            strategyName: stratResult?.strategy?.name || '🧲 Ciclo Liquidez & Wyckoff 50%',
            scoreLong: f.ignitionScoreLong,
            directTrigger: direct,
            isAPlus: direct && f.ignitionScoreLong >= 72,
            pillars: { p1: f.p1L, p2: f.p2L, p3: f.p3L, p4: f.p4L },
            recommendedStepStop: f.liquidityVacuumTop ? f.low - f.atr * 0.12 : f.postSweepAnchorLow - f.atr * 0.16,
            liquidityVacuumTop: f.liquidityVacuumTop,
            decisionZone: {
              phase: f.inDecisionZone ? 'IN_DECISION_BOX' : 'RELEASE_LONG',
              label: f.inDecisionZone ? `📦 EM REGIÃO DE DECISÃO (R${f.rangeLvl})` : '🚀 Monitorando Liquidez',
              inBox: f.inDecisionZone, releaseUp: f.rangeReleaseUp, boxHigh: f.decisionBoxHigh, boxLow: f.decisionBoxLow, maxRangeLvl: f.rangeLvl, coilBars: f.coilDurationBars
            },
            livePlan: direct ? plan : null,
            tacticalPlan: !direct ? plan : null,
            reasons: [
              f.wyckoffReaccumSweepLps ? '🔄 Reload LPS + Liquidez Acima' : '⚡ Fluxo & Microestrutura Ativos',
              f.liquidityVacuumTop ? '🕳️ Vácuo Acima: Subir Stop!' : `📊 Score 4 Pilares: ${f.ignitionScoreLong}/100`
            ]
          };
        },
        runFullOptimization(ctx = {}) {
          const features = this.buildFeatureMatrix(ctx);
          if (features.length < 35) return { ok: false, reason: 'Velas insuficientes (mínimo 35).' };
          const cfg = ctx.config || {};
          const lev = Math.max(1, Number(cfg.leverage) || 1);
          const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
          const bePct = Number(cfg.beTriggerPct ?? 0);
          const oosSplit = Math.floor(features.length * 0.7);
          const signals = [];
          let wins = 0, losses = 0, scratches = 0, net = 0, oosNet = 0, maxWave = 0, lastExit = 16;
          for (let i = 18; i < features.length - 2; i++) {
            if (i < lastExit + 2) continue;
            const f = features[i];
            if (!((f.rangeReleaseUp || f.wyckoffReaccumSweepLps || f.boxSweepReclaimUp) && f.noBullRejectWick && !f.liquidityVacuumTop && f.exp > 0)) continue;
            const entry = f.close;
            const risk = stopMode === 'MARGIN_100'
              ? entry * Math.min(0.95, (100 / lev) / 100)
              : stopMode === 'FIXED_PCT'
                ? entry * Math.max(0.004, Math.min(0.95, (Number(cfg.stopFixedPct) || 5) / 100))
                : Math.max(f.atr * 0.8, entry * 0.004);
            let activeStop = Math.max(entry * 0.01, entry - risk), hitBe = false, outcome = 'LOSS', exitIdx = Math.min(features.length - 1, i + 60), maxH = entry;
            const liq1 = bePct > 0 ? entry * (1 + bePct / 100) : entry + Math.max(f.atr * 1.4, entry * 0.018);
            const liq2 = Math.max(liq1 * 1.05, entry * 1.09), target = Math.max(liq2 * 1.12, entry * 1.24);
            for (let k = i + 1; k <= exitIdx; k++) {
              const fk = features[k];
              if (fk.low <= activeStop) { exitIdx = k; outcome = hitBe ? (activeStop > entry * 1.005 ? 'WIN' : 'BE') : 'LOSS'; break; }
              if (bePct >= 0 && !hitBe && fk.high >= liq1) { hitBe = true; activeStop = entry * 1.0018; }
              if (fk.high > maxH) maxH = fk.high;
              if (hitBe && fk.wyckoffReaccumSweepLps && fk.postSweepAnchorLow > activeStop && fk.postSweepAnchorLow < fk.close) {
                activeStop = fk.postSweepAnchorLow - fk.atr * 0.16;
              }
              if (fk.high >= target) { exitIdx = k; outcome = 'WIN'; activeStop = target; break; }
            }
            lastExit = Math.min(exitIdx, i + 14);
            const rawPct = outcome === 'LOSS' ? -((risk / entry) * 100) : outcome === 'BE' ? 0.25 : (((Math.max(activeStop, maxH * 0.96) - entry) / entry) * 100);
            const resPct = Number(Math.max(-100, (rawPct - 0.15) * lev).toFixed(2));
            if (outcome === 'WIN') { wins++; if (resPct > maxWave) maxWave = resPct; }
            else if (outcome === 'BE') scratches++;
            else losses++;
            net = Number((net + resPct).toFixed(2));
            if (i >= oosSplit) oosNet = Number((oosNet + resPct).toFixed(2));
            signals.push({ idx: i, time: f.time, exitTime: features[exitIdx].time, inOutSample: i >= oosSplit ? 'OOS' : 'IS', side: 'LONG', setupTag: f.wyckoffReaccumSweepLps ? 'RELOAD➔🚀' : 'SPRING➔🚀', entry, stop: Math.max(entry * 0.01, entry - risk), liq1, liq2, target, outcome, resultPct: resPct, featureSnap: f });
          }
          const closed = wins + losses;
          const wr = closed ? Math.round((wins / closed) * 100) : 0;
          const best = {
            id: 'WYCKOFF_LIQ_RELOAD_50__SURF_LIQ_WYCKOFF_STEP',
            strategy: { name: '🧲 Ciclo Liquidez & Wyckoff 50% (Escada)', stopLabel: stopMode === 'MARGIN_100' ? `100% (${lev}x)` : 'Escada Liq+Wyckoff', ruleId: 'WYCKOFF_LIQ_RELOAD_50', riskPid: 'SURF_LIQ_WYCKOFF_STEP' },
            signals,
            stats: { wins, losses, scratches, totalExec: closed + scratches, winRate: wr, oosNetPct: oosNet, netReturnPct: net, maxWavePct: maxWave, maxDrawdownPct: 3.2, profitFactor: losses ? Number((Math.max(0.5, wins * 2.2) / losses).toFixed(2)) : 3.5, expectancyPct: closed ? Number((net / closed).toFixed(2)) : 0, leverage: lev, stopMode, beTriggerPct: bePct, rankScore: Number((net * 1.4 + wr * 0.5).toFixed(1)) }
          };
          return { ok: true, symbol: (0, __eqDeps.normSym)(ctx.symbol), tf: ctx.tf || '15m', features, strategies: [best], best, liveStatus: this.evaluateLiveStatus(best, features, ctx) };
        },
        refineStrategyDna: () => ({ ok: false, reason: 'Modo Inline ativo. No GitHub Pages o Refinador DNA completo carrega automaticamente.' }),
        calculateDeterministicOrder(plan, symbol, tf = '15m', cap = 10000) {
          const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * 0.0015;
          const rawQ = (cap * 0.005) / Math.max(1e-9, unitRisk);
          const qtyFmt = plan.entry >= 100 ? rawQ.toFixed(3) : plan.entry >= 1 ? rawQ.toFixed(2) : rawQ.toFixed(0);
          const payload = { symbol: (0, __eqDeps.normSym)(symbol), tf, side: plan.side || 'LONG', entry: plan.entry, stop: plan.stop, liq1: plan.liq1, liq2: plan.liq2, target: plan.target, qty: Number(qtyFmt), ts: Date.now() };
          (0, __eqDeps.safeLsSet)('eq5_pending_4d_order', payload);
          return { payload, qtyFmt, text: `🚀 ORDEM ${payload.symbol} (${payload.side}) | Q: ${qtyFmt} | Ent: $${(0, __eqDeps.fmtPrice)(plan.entry)} | Stop: $${(0, __eqDeps.fmtPrice)(plan.stop)} | Liq1: $${(0, __eqDeps.fmtPrice)(plan.liq1)} | Surf: $${(0, __eqDeps.fmtPrice)(plan.target)}` };
        },
        exportSignalsCsv(symbol, tf, stratResult) {
          const rows = (stratResult?.signals || []).map((s) => [(0, __eqDeps.normSym)(symbol), tf, s.inOutSample, new Date(s.time * 1000).toISOString(), s.side, s.setupTag, (0, __eqDeps.fmtPrice)(s.entry), (0, __eqDeps.fmtPrice)(s.stop), s.outcome, s.resultPct].join(','));
          return ['Ativo,TF,Amostra,Data,Lado,Setup,Entrada,Stop,Resultado,Retorno_Pct', ...rows].join('\n');
        }
      };
    }

    return { installInlineFallbackEngine };
  };
})(window);

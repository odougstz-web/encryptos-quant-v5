(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosSurfExit = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function ({ DEFAULT_CONFIG, fmtUsd }) {
  'use strict';

function mapPostEntryWaveLevels(f, side, liveLiquidity = null, customCfg = null) {
    const entry = f.close, dir = side === 'LONG' ? 1 : -1;
    const cfg = customCfg ? { ...DEFAULT_CONFIG, ...customCfg } : DEFAULT_CONFIG;
    const lev = Math.max(1, Number(cfg.leverage) || 1);
    const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
    const beTriggerPct = Number(cfg.beTriggerPct ?? 0);

    let risk = 0, stop = 0, stopTag = 'Estrutural';
    if (stopMode === 'MARGIN_100') {
      const frac = Math.min(0.95, (100 / lev) / 100);
      risk = entry * frac;
      stop = dir === 1 ? Math.max(entry * 0.01, entry - risk) : entry + risk;
      stopTag = `Stop 100% (${lev}x • ${(frac * 100).toFixed(1)}%)`;
    } else if (stopMode === 'FIXED_PCT') {
      const frac = Math.max(0.004, Math.min(0.95, (Number(cfg.stopFixedPct) || 5) / 100));
      risk = entry * frac;
      stop = dir === 1 ? Math.max(entry * 0.01, entry - risk) : entry + risk;
      stopTag = `Stop Fixo ${(frac * 100).toFixed(1)}%`;
    } else {
      const minRisk = Math.max(f.atr * 0.58, entry * 0.0028);
      let anchor = dir === 1 ? Math.min(f.low, f.low4) : Math.max(f.high, f.high4);
      if (f.coiledFuel && Number.isFinite(f.decisionBoxLow) && Number.isFinite(f.decisionBoxHigh)) {
        if (dir === 1 && f.decisionBoxLow < entry) anchor = Math.max(anchor, Math.min(f.low, f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxLow));
        else if (dir === -1 && f.decisionBoxHigh > entry) anchor = Math.min(anchor, Math.max(f.high, f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxHigh));
      }
      const rawStop = anchor - dir * f.atr * 0.18;
      risk = Math.min(f.atr * 2.05, Math.max(minRisk, Math.abs(entry - rawStop)));
      stop = entry - dir * risk;
    }

    const refStep = stopMode === 'STRUCTURAL' ? risk : Math.max(f.atr * 1.15, entry * 0.025);
    const walls = liveLiquidity?.walls || [], eqhEql = liveLiquidity?.eqhEql || null;
    const candidates = [];
    const pools = dir === 1 ? (f.poolsAbove || []) : (f.poolsBelow || []);
    for (const p of pools) {
      if ((p - entry) * dir > refStep * 1.15) candidates.push({ price: p, label: dir === 1 ? 'Topo/Stops' : 'Fundo/Stops', usd: 0 });
    }
    const wantSide = dir === 1 ? 'ASK' : 'BID';
    for (const w of walls) {
      if (w.side === wantSide && (w.price - entry) * dir > refStep * 1.15) {
        candidates.push({ price: w.price, label: `Parede ${w.mkt || 'BOOK'}`, usd: w.usd || 0 });
      }
    }
    if (dir === 1 && eqhEql?.eqHigh && eqhEql.eqHigh > entry + refStep * 1.15) candidates.push({ price: eqhEql.eqHigh, label: `EQH (${eqhEql.eqHighTouches}x)`, usd: 0 });
    if (dir === -1 && eqhEql?.eqLow && eqhEql.eqLow < entry - refStep * 1.15) candidates.push({ price: eqhEql.eqLow, label: `EQL (${eqhEql.eqLowTouches}x)`, usd: 0 });
    candidates.sort((a, b) => (a.price - b.price) * dir);

    let liq1 = 0, liq1Label = '';
    if (beTriggerPct > 0) {
      liq1 = entry * (1 + dir * (beTriggerPct / 100));
      liq1Label = `+${beTriggerPct}% (Trava 0 a 0)`;
    } else {
      const c1 = candidates.find((c) => Math.abs(c.price - entry) >= refStep * 1.30 && Math.abs(c.price - entry) <= refStep * 2.4);
      liq1 = c1 ? c1.price : entry + dir * refStep * 1.55;
      liq1Label = c1 ? (c1.usd ? `${c1.label} ${fmtUsd(c1.usd)}` : c1.label) : '1.55R (25% + BE)';
    }

    const minDist2 = Math.max(refStep * 2.5, Math.abs(liq1 - entry) * 1.65);
    const c2 = candidates.find((c) => Math.abs(c.price - entry) >= minDist2 && Math.abs(c.price - entry) <= refStep * 5.8);
    const fallbackLiq2 = dir === 1 ? Math.max(liq1 * 1.045, entry + refStep * 3.25) : Math.min(liq1 * 0.955, entry - refStep * 3.25);
    const liq2 = c2 ? c2.price : fallbackLiq2;
    const liq2Label = c2 ? (c2.usd ? `${c2.label} ${fmtUsd(c2.usd)}` : c2.label) : '3.25R (Parcial 2)';

    const minDist3 = Math.max(refStep * 5.3, Math.abs(liq2 - entry) * 1.45);
    const biggestWall = candidates.filter((c) => Math.abs(c.price - entry) >= minDist3)
      .sort((a, b) => (b.usd - a.usd) || (Math.abs(b.price - entry) - Math.abs(a.price - entry)))[0];
    const fallbackTarget = dir === 1 ? Math.max(liq2 * 1.09, entry + refStep * 7.0) : Math.min(liq2 * 0.91, entry - refStep * 7.0);
    const target = biggestWall ? biggestWall.price : fallbackTarget;
    const maxLabel = biggestWall ? (biggestWall.usd ? `Mega ${fmtUsd(biggestWall.usd)}` : 'Pool Macro') : 'Surf Chandelier + Clímax';

    return { entry, stop, risk, liq1, liq1Label, liq2, liq2Label, target, maxLabel, leverage: lev, stopMode, stopTag, beTriggerPct };
  }

function simulateStrategy(strategy, features, customCfg = {}) {
    const cfg = { ...DEFAULT_CONFIG, ...customCfg };
    const surfMode = strategy.surfMode || 'MEGA_WAVE_RUNNER';
    const isLiqStep = surfMode === 'LIQ_WYCKOFF_STEP';
    const isMegaRunner = surfMode === 'MEGA_WAVE_RUNNER' || isLiqStep;
    const leverage = Math.max(1, Number(cfg.leverage) || 1);
    const beTriggerPct = Number(cfg.beTriggerPct ?? 0), beEnabled = beTriggerPct >= 0;
    const oosSplitIdx = Math.floor(features.length * cfg.oosSplitRatio);

    const signals = [], equityCurvePts = [];
    let wins = 0, losses = 0, scratches = 0, oosWins = 0, oosLosses = 0, oosNetPct = 0;
    let netReturnPct = 0, grossWinPct = 0, grossLossPct = 0, maxWavePct = 0;
    let equityCurve = 0, peakEquity = 0, maxDrawdownPct = 0, lastExitIdx = 15;

    for (let i = 16; i < features.length - 1; i++) {
      if (i < lastExitIdx + cfg.cooldownBars) continue;
      const f = features[i], side = strategy.check(f);
      if (!side) continue;

      const dir = side === 'LONG' ? 1 : -1;
      const { entry, stop, risk, liq1, liq2, target } = strategy.calcLevels(f, side, null, cfg);
      const beStopPrice = entry * (1 + dir * 0.0018);
      const moveRef = Math.min(risk, Math.max(f.atr * 1.15, entry * 0.012) * 2.2);

      let activeStop = stop, hitLiq1 = false, hitLiq2 = false, hitLiq3 = false;
      let peakFavPrice = dir === 1 ? f.high : f.low;
      let realizedPctWeighted = 0, remainingWeight = 1.0, outcome = 'OPEN', exitIdx = features.length - 1;
      const horizon = Math.min(features.length, i + (isMegaRunner ? Math.max(cfg.maxHoldBars, 200) : cfg.maxHoldBars));

      const pctMove = (price) => (((price - entry) * dir) / entry) * 100;
      const reached = (favP, lvl) => dir === 1 ? favP >= lvl : favP <= lvl;
      const improveStop = (cand, closeP) => {
        if (dir === 1 ? (cand > activeStop && cand < closeP) : (cand < activeStop && cand > closeP)) activeStop = cand;
      };

      for (let k = i + 1; k < horizon; k++) {
        const fut = features[k];
        const favP = dir === 1 ? fut.high : fut.low, advP = dir === 1 ? fut.low : fut.high;
        if ((favP - peakFavPrice) * dir > 0) peakFavPrice = favP;
        const favMoveR = ((favP - entry) * dir) / Math.max(1e-9, moveRef);

        // 1. Checagem prioritária de Stop / Break-Even / Trailing
        if (dir === 1 ? advP <= activeStop : advP >= activeStop) {
          realizedPctWeighted += remainingWeight * pctMove(activeStop);
          remainingWeight = 0; exitIdx = k;
          outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 ? 'BE' : 'LOSS');
          break;
        }

        // 2. Liq 1 / Gatilho de 0 a 0 (Break-Even pós-custos)
        if (beEnabled && !hitLiq1 && reached(favP, liq1)) {
          hitLiq1 = true;
          const w1 = beTriggerPct > 0 ? 0.15 : (isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25));
          realizedPctWeighted += w1 * pctMove(liq1);
          remainingWeight -= w1;
          if ((beStopPrice - activeStop) * dir > 0) activeStop = beStopPrice;
        }

        if (surfMode === 'LIQ_TARGETS' && hitLiq1 && reached(favP, liq2)) {
          realizedPctWeighted += remainingWeight * pctMove(liq2);
          remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
        }
        if (!isMegaRunner && reached(favP, target)) {
          realizedPctWeighted += remainingWeight * pctMove(target);
          remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
        }

        // 3. Condução em Escada / Super Surf pós-Liq 1 (Simétrica Long & Short!)
        if (hitLiq1) {
          if (!hitLiq2 && reached(favP, liq2)) {
            hitLiq2 = true;
            if (surfMode === 'CHANDELIER_CLIMAX' || isMegaRunner) {
              const w2 = isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25);
              realizedPctWeighted += w2 * pctMove(liq2);
              remainingWeight -= w2;
            }
            const lockProf = entry + (liq1 - entry) * (isMegaRunner ? 0.95 : 0.90);
            if ((lockProf - activeStop) * dir > 0) activeStop = lockProf;
          }

          const newPivot = dir === 1 ? fut.newPivotLow : fut.newPivotHigh;
          const isClimax = dir === 1
            ? (fut.rsi >= 79 && (fut.close < fut.open || fut.upperWickPct >= 0.45))
            : (fut.rsi <= 21 && (fut.close > fut.open || fut.lowerWickPct >= 0.45));
          const isInstExh = dir === 1 ? fut.institutionalExhaustionTop : fut.institutionalExhaustionBot;

          if (isLiqStep) {
            const sweptDone = dir === 1 ? (fut.wyckoffReaccumSweepLps || fut.wyckoffSpringBull) : (fut.wyckoffRedistSweepLpsy || fut.wyckoffUtadBear);
            const sweepAnchor = dir === 1 ? fut.postSweepAnchorLow : fut.postSweepAnchorHigh;
            if (sweptDone && (sweepAnchor - entry) * dir > 0) improveStop(sweepAnchor - dir * fut.atr * 0.16, fut.close);
            if (hitLiq2 && newPivot && (newPivot - liq1) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.28, fut.close);

            const isVacuum = dir === 1 ? fut.liquidityVacuumTop : fut.liquidityVacuumBottom;
            if (favMoveR >= 2.8 && (isVacuum || isInstExh)) {
              if (favMoveR >= 5.5 && (dir === 1 ? fut.close < fut.open : fut.close > fut.open)) {
                realizedPctWeighted += remainingWeight * pctMove(fut.close);
                remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
              }
              improveStop((dir === 1 ? fut.low : fut.high) - dir * fut.atr * 0.12, fut.close);
            }
          } else if (isMegaRunner) {
            if (!hitLiq3 && reached(favP, target)) {
              hitLiq3 = true;
              realizedPctWeighted += 0.20 * pctMove(target);
              remainingWeight -= 0.20;
              if ((liq2 - activeStop) * dir > 0) activeStop = liq2;
            }
            const extremeClimax = dir === 1
              ? (fut.rsi >= 83 && fut.close < fut.open && fut.upperWickPct >= 0.45)
              : (fut.rsi <= 17 && fut.close > fut.open && fut.lowerWickPct >= 0.45);
            if ((favMoveR >= 5.0 && isInstExh) || (favMoveR >= 7.5 && extremeClimax)) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq2) {
              improveStop(peakFavPrice - dir * fut.atr * (hitLiq3 ? 2.65 : 3.05), fut.close);
              if (newPivot && (newPivot - liq1) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.32, fut.close);
            }
          } else if (surfMode === 'CHANDELIER_CLIMAX') {
            if (favMoveR >= 4.2 && isClimax) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq2) improveStop(peakFavPrice - dir * fut.atr * 2.25, fut.close);
            if (newPivot && (newPivot - entry) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.18, fut.close);
          } else if (surfMode === 'HL_TRAIL' && newPivot && (newPivot - entry) * dir > 0) {
            improveStop(newPivot - dir * fut.atr * 0.18, fut.close);
          } else if (surfMode === 'EMA21_TRAIL' && favMoveR >= 2.0 && (dir === 1 ? fut.close < fut.ema21 : fut.close > fut.ema21)) {
            realizedPctWeighted += remainingWeight * pctMove(fut.close);
            remainingWeight = 0; exitIdx = k; outcome = realizedPctWeighted > 0.25 ? 'WIN' : 'BE'; break;
          }
        }
      }

      if (remainingWeight > 0) {
        const lastBar = features[Math.min(features.length - 1, horizon - 1)];
        realizedPctWeighted += remainingWeight * pctMove(lastBar.close);
        if (horizon < features.length) {
          exitIdx = horizon - 1;
          outcome = realizedPctWeighted > 0.28 ? 'WIN' : (realizedPctWeighted >= -0.15 ? 'BE' : 'LOSS');
        }
      }

      const rawPricePct = Number((realizedPctWeighted - cfg.totalCostPct).toFixed(2));
      const resultPct = Number(Math.max(-100, rawPricePct * leverage).toFixed(2));
      if (outcome !== 'OPEN') lastExitIdx = Math.max(i + 1, Math.min(exitIdx, i + 18));

      if (outcome === 'WIN') {
        wins++; grossWinPct += Math.max(0, resultPct);
        if (resultPct > maxWavePct) maxWavePct = resultPct;
        if (i >= oosSplitIdx) { oosWins++; oosNetPct += resultPct; }
      } else if (outcome === 'LOSS') {
        losses++; grossLossPct += Math.abs(Math.min(0, resultPct));
        if (i >= oosSplitIdx) { oosLosses++; oosNetPct += resultPct; }
      } else if (outcome === 'BE') {
        scratches++;
        if (i >= oosSplitIdx) oosNetPct += resultPct;
      }

      if (outcome !== 'OPEN') {
        netReturnPct += resultPct;
        equityCurve = Number((equityCurve + resultPct).toFixed(2));
        if (equityCurve > peakEquity) peakEquity = equityCurve;
        const dd = peakEquity - equityCurve;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        equityCurvePts.push({ time: features[exitIdx]?.time || f.time, equityPct: equityCurve });
      }

      const setupTag = (f.boxSweepReclaimUp || f.boxSweepRejectDown) ? `SWEEP➔🚀 ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.rangeReleaseUp || f.rangeReleaseDown) ? `BOX➔🚀 ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.tlFlipBull || f.tlFlipBear) ? `TL ${f.tpsJumpRatio.toFixed(1)}x`
        : f.coiledFuel ? `COIL ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3) ? `IGN ${f.tpsJumpRatio.toFixed(1)}x` : 'IGN';

      signals.push({
        idx: i, time: f.time, exitTime: features[exitIdx]?.time || f.time,
        inOutSample: i >= oosSplitIdx ? 'OOS' : 'IS', side, setupTag,
        entry, stop, liq1, liq2, target, leverage, outcome, rawPricePct, resultPct, featureSnap: f
      });
    }

    const closedCount = wins + losses, totalExec = closedCount + scratches;
    const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 100) : 0;
    const oosClosed = oosWins + oosLosses, oosWinRate = oosClosed > 0 ? Math.round((oosWins / oosClosed) * 100) : 0;
    const expectancyPct = totalExec > 0 ? Number((netReturnPct / totalExec).toFixed(2)) : 0;
    const profitFactor = grossLossPct > 0.05 ? Number((grossWinPct / grossLossPct).toFixed(2)) : (grossWinPct > 0 ? 9.9 : 0);
    const samplePenalty = totalExec < 3 ? -35 : (totalExec < 5 ? -12 : 0);
    const oosBonus = oosNetPct > 0 ? Math.min(20, oosNetPct * 1.25) : oosNetPct * 1.45;
    const assertScore = winRate * 0.95 + (oosClosed > 0 ? oosWinRate * 0.45 : winRate * 0.20) + (winRate >= 72 ? 14 : winRate >= 62 ? 7 : winRate < 50 ? -18 : 0);
    const rankScore = Number((netReturnPct * 1.15 + assertScore + expectancyPct * 6.5 + Math.min(6, profitFactor) * 11 + oosBonus - maxDrawdownPct * 1.35 + samplePenalty).toFixed(1));

    return {
      id: strategy.id, strategy, signals, equityCurve: equityCurvePts,
      stats: {
        wins, losses, scratches, totalExec, winRate, oosWins, oosLosses, oosWinRate,
        oosNetPct: Number(oosNetPct.toFixed(2)), expectancyPct, netReturnPct: Number(netReturnPct.toFixed(2)),
        maxWavePct: Number(maxWavePct.toFixed(2)), maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
        profitFactor, leverage, stopMode: cfg.stopMode, beTriggerPct, rankScore
      }
    };
  }

  return { mapPostEntryWaveLevels, simulateStrategy };
});

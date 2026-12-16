/**
 * PARTE 3/5 DO MOTOR — CONDUÇÃO FRACTAL MTF, SAÍDA NA LIQUIDEZ & RANKING ANTI-ILUSÃO
 * Arquivo Oficial: js/strategy/surf-exit.js
 * Global / Node:   window.EncryptosSurfExit (v5.0.0 Modular)
 *
 * Responsabilidades isoladas deste módulo:
 *  1. Mapear níveis pós-entrada (Stop Estrutural / 100% Margem / Fixo + Liq 1 BE + Liq 2 Pool + Paredes 5-Ex/CG + EQH/EQL);
 *  2. Executar o Surf Fractal Multi-Timeframe (FRACTAL_MTF_LIQ): após travar o 0x0 pós-0,15% em Liq 1,
 *     ignora micro-recuos curtos (mantendo pelos pivôs HTF 15m/1h e Reloads LPS) e só reativa saída rápida
 *     no gráfico curto quando limpa a piscina de liquidez ou entra em Vácuo/UTAD com exaustão HFT;
 *  3. Calcular o rankScore normalizado sem distorção da alavancagem 10x, bloqueando falsos campeões de
 *     1 único trade com OOS = 0% e premiando consistência real no Teste Cego (30% Out-of-Sample).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosSurfExit = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function ({ DEFAULT_CONFIG, fmtUsd }) {
 

  function mapPostEntryWaveLevels(f, side, liveLiquidity = null, customCfg = null) {
    const entry = f.close;
    const dir = side === 'LONG' ? 1 : -1;
    const cfg = customCfg ? { ...DEFAULT_CONFIG, ...customCfg } : DEFAULT_CONFIG;
    const lev = Math.max(1, Number(cfg.leverage) || 1);
    const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
    const surfLadderEnabled = cfg.surfLadderEnabled === true;
    const totalCostPct = Math.max(0, Number(cfg.totalCostPct ?? 0.15));
    const beTriggerPct = surfLadderEnabled
      ? (Number(cfg.surfBeTriggerRoePct ?? 35) / lev + totalCostPct)
      : Number(cfg.beTriggerPct ?? 0);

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
      const minRisk = Math.max(f.atr * 0.60, entry * 0.0030);
      let anchor = dir === 1 ? Math.min(f.low, f.low4 ?? f.low) : Math.max(f.high, f.high4 ?? f.high);
      if (f.coiledFuel && Number.isFinite(f.decisionBoxLow) && Number.isFinite(f.decisionBoxHigh)) {
        if (dir === 1 && f.decisionBoxLow < entry) {
          anchor = Math.max(anchor, Math.min(f.low, (f.decisionBoxWidthPct || 0) > 2.2 ? f.decisionBoxMid : f.decisionBoxLow));
        } else if (dir === -1 && f.decisionBoxHigh > entry) {
          anchor = Math.min(anchor, Math.max(f.high, (f.decisionBoxWidthPct || 0) > 2.2 ? f.decisionBoxMid : f.decisionBoxHigh));
        }
      }
      const rawStop = anchor - dir * f.atr * 0.20;
      risk = Math.min(f.atr * 2.15, Math.max(minRisk, Math.abs(entry - rawStop)));
      stop = entry - dir * risk;
    }

    const refStep = stopMode === 'STRUCTURAL' ? risk : Math.max(f.atr * 1.20, entry * 0.022);
    const walls = Array.isArray(liveLiquidity?.walls) ? liveLiquidity.walls : [];
    const eqhEql = liveLiquidity?.eqhEql || null;
    const candidates = [];

    const pools = dir === 1 ? (f.poolsAbove || []) : (f.poolsBelow || []);
    for (const p of pools) {
      if ((p - entry) * dir > refStep * 1.15) {
        candidates.push({ price: p, label: dir === 1 ? 'Topo/Stops' : 'Fundo/Stops', usd: 0 });
      }
    }

    const wantSide = dir === 1 ? 'ASK' : 'BID';
    for (const w of walls) {
      if (w && w.side === wantSide && Number.isFinite(w.price) && (w.price - entry) * dir > refStep * 1.15) {
        candidates.push({ price: w.price, label: `Parede ${w.mkt || 'BOOK'}`, usd: Number(w.usd) || 0 });
      }
    }

    if (dir === 1 && eqhEql?.eqHigh && eqhEql.eqHigh > entry + refStep * 1.15) {
      candidates.push({ price: eqhEql.eqHigh, label: `EQH (${eqhEql.eqHighTouches || 2}x)`, usd: 0 });
    }
    if (dir === -1 && eqhEql?.eqLow && eqhEql.eqLow < entry - refStep * 1.15) {
      candidates.push({ price: eqhEql.eqLow, label: `EQL (${eqhEql.eqLowTouches || 2}x)`, usd: 0 });
    }
    candidates.sort((a, b) => (a.price - b.price) * dir);

    let liq1 = 0, liq1Label = '', liq2 = 0, liq2Label = '', beTriggerPrice = 0;
    if (surfLadderEnabled) {
      const beSpotPct = Number(cfg.surfBeTriggerRoePct ?? 35) / lev + totalCostPct;
      const partial1SpotPct = Number(cfg.surfPartial1RoePct ?? 75) / lev + totalCostPct;
      const partial2SpotPct = Number(cfg.surfPartial2RoePct ?? 150) / lev + totalCostPct;
      beTriggerPrice = entry * (1 + dir * (beSpotPct / 100));
      liq1 = entry * (1 + dir * (partial1SpotPct / 100));
      liq2 = entry * (1 + dir * (partial2SpotPct / 100));
      liq1Label = '+75% ROE (25% parcial)';
      liq2Label = '+150% ROE (25% parcial)';
    } else {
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
      liq2 = c2 ? c2.price : fallbackLiq2;
      liq2Label = c2 ? (c2.usd ? `${c2.label} ${fmtUsd(c2.usd)}` : c2.label) : '3.25R (Parcial 2)';
    }

    const minDist3 = Math.max(refStep * 5.3, Math.abs(liq2 - entry) * 1.45);
    const biggestWall = candidates
      .filter((c) => Math.abs(c.price - entry) >= minDist3)
      .sort((a, b) => (b.usd - a.usd) || (Math.abs(b.price - entry) - Math.abs(a.price - entry)))[0];
    const fallbackTarget = dir === 1 ? Math.max(liq2 * 1.09, entry + refStep * 7.0) : Math.min(liq2 * 0.91, entry - refStep * 7.0);
    const target = biggestWall ? biggestWall.price : fallbackTarget;
    const maxLabel = biggestWall ? (biggestWall.usd ? `Mega ${fmtUsd(biggestWall.usd)}` : 'Pool Macro') : 'Surf Fractal + Liquidez';

    return {
      entry,
      stop,
      risk,
      liq1,
      liq1Label,
      liq2,
      liq2Label,
      target,
      maxLabel,
      leverage: lev,
      stopMode,
      stopTag,
      beTriggerPct,
      beTriggerPrice,
      surfLadderEnabled
    };
  }

  function simulateStrategy(strategy, features, customCfg = {}, liveLiq = null) {
    const cfg = { ...DEFAULT_CONFIG, ...customCfg };
    const surfMode = strategy.surfMode || 'FRACTAL_MTF_LIQ';
    const isFractalMtf = surfMode === 'FRACTAL_MTF_LIQ';
    const isLiqStep = surfMode === 'LIQ_WYCKOFF_STEP' || isFractalMtf;
    const isMegaRunner = surfMode === 'MEGA_WAVE_RUNNER' || isLiqStep;
    const leverage = Math.max(1, Number(cfg.leverage) || 1);
    const surfLadderMode = Boolean(isFractalMtf && cfg.surfLadderEnabled !== false);
    const beTriggerPct = Number(cfg.beTriggerPct ?? 0);
    const beEnabled = surfLadderMode || beTriggerPct >= 0;
    const oosSplitIdx = Math.floor(features.length * cfg.oosSplitRatio);

    const signals = [], equityCurvePts = [];
    let wins = 0, losses = 0, scratches = 0;
    let oosWins = 0, oosLosses = 0, oosNetPct = 0, oosUnlevNet = 0;
    let netReturnPct = 0, unlevNetSum = 0, grossWinPct = 0, grossLossPct = 0, maxWavePct = 0;
    let equityCurve = 0, peakEquity = 0, maxDrawdownPct = 0, lastExitIdx = 15;

    for (let i = 16; i < features.length - 1; i++) {
      if (i < lastExitIdx + cfg.cooldownBars) continue;
      const f = features[i];
      const side = strategy.check(f);
      if (!side) continue;

      const dir = side === 'LONG' ? 1 : -1;
      // Nas últimas velas da série, acopla também as paredes reais do book se presentes
      const useLiq = (liveLiq && i >= features.length - 40) ? liveLiq : null;
      const levelsCfg = { ...cfg, surfLadderEnabled: surfLadderMode };
      const { entry, stop, risk, liq1, liq2, target, beTriggerPrice } = strategy.calcLevels(f, side, useLiq, levelsCfg);
      const beStopPrice = entry * (1 + dir * 0.0018); // +0,18% cobre os custos e o slippage da simulação
      const ladderBePrice = Number(beTriggerPrice) > 0
        ? beTriggerPrice
        : entry * (1 + dir * ((Number(cfg.surfBeTriggerRoePct ?? 35) / leverage + Number(cfg.totalCostPct ?? 0.15)) / 100));
      const moveRef = Math.min(risk, Math.max(f.atr * 1.15, entry * 0.012) * 2.2);

      let activeStop = stop, hitBe = false, hitLiq1 = false, hitLiq2 = false, hitLiq3 = false, poolSwept = false;
      let peakFavPrice = dir === 1 ? f.high : f.low;
      let realizedPctWeighted = 0, remainingWeight = 1.0, outcome = 'OPEN', exitIdx = features.length - 1;
      let exitReason = 'HORIZON';
      const barTimeA = Number(f.time);
      const barTimeB = Number(features[i + 1]?.time);
      const rawBarSeconds = Math.abs(barTimeB - barTimeA);
      const barSeconds = rawBarSeconds > 1e12 ? rawBarSeconds / 1000 : (rawBarSeconds > 0 ? rawBarSeconds : 900);
      const surfBarsForTimeLimit = Math.max(1, Math.ceil((Number(cfg.surfMaxHoldHours ?? 72) * 3600) / barSeconds));
      const horizonBars = surfLadderMode
        ? surfBarsForTimeLimit
        : (isMegaRunner ? Math.max(cfg.maxHoldBars, 210) : cfg.maxHoldBars);
      const horizon = Math.min(features.length, i + horizonBars);

      const pctMove = (price) => (((price - entry) * dir) / entry) * 100;
      const reached = (favP, lvl) => dir === 1 ? favP >= lvl : favP <= lvl;
      const improveStop = (cand, closeP) => {
        if (!Number.isFinite(cand)) return;
        if (dir === 1 ? (cand > activeStop && cand < closeP * 0.9992) : (cand < activeStop && cand > closeP * 1.0008)) {
          activeStop = cand;
        }
      };

      for (let k = i + 1; k < horizon; k++) {
        const fut = features[k];
        const favP = dir === 1 ? fut.high : fut.low;
        const advP = dir === 1 ? fut.low : fut.high;
        if ((favP - peakFavPrice) * dir > 0) peakFavPrice = favP;
        const favMoveR = ((favP - entry) * dir) / Math.max(1e-9, moveRef);
        // 1. Checagem prioritária de Stop / Break-Even / Escada
        if (dir === 1 ? advP <= activeStop : advP >= activeStop) {
          realizedPctWeighted += remainingWeight * pctMove(activeStop);
          remainingWeight = 0;
          exitIdx = k;
          outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 ? 'BE' : 'LOSS');
          exitReason = outcome === 'WIN' ? 'ESCADA_HTF' : (hitLiq1 ? 'BREAK_EVEN_0X0' : 'STOP_LOSS');
          break;
        }

        // 2. Escudo 0x0 +35% ROE (sem parcial); depois parciais oficiais de 25% em +75% e +150%.
        if (surfLadderMode) {
          if (!hitBe && reached(favP, ladderBePrice)) {
            hitBe = true;
            if ((beStopPrice - activeStop) * dir > 0) improveStop(beStopPrice, fut.close);
          }
          if (!hitLiq1 && reached(favP, liq1)) {
            hitLiq1 = true;
            const partialPct = Math.min(0.25, Number(cfg.surfPartialPct ?? 25) / 100);
            realizedPctWeighted += partialPct * pctMove(liq1);
            remainingWeight = Math.max(0, remainingWeight - partialPct);
            const lock25 = entry * (1 + dir * ((25 / leverage + Number(cfg.totalCostPct ?? 0.15)) / 100));
            improveStop(lock25, fut.close);
          }
          if (!hitLiq2 && reached(favP, liq2)) {
            hitLiq2 = true;
            const partialPct = Math.min(0.25, Number(cfg.surfPartialPct ?? 25) / 100);
            realizedPctWeighted += partialPct * pctMove(liq2);
            remainingWeight = Math.max(0, remainingWeight - partialPct);
            const lock50 = entry * (1 + dir * ((50 / leverage + Number(cfg.totalCostPct ?? 0.15)) / 100));
            improveStop(lock50, fut.close);
          }
          // Revalida o stop recém-armado na mesma vela: o backtest não pode ignorar o retorno ao nível protegido.
          if (dir === 1 ? advP <= activeStop : advP >= activeStop) {
            realizedPctWeighted += remainingWeight * pctMove(activeStop);
            remainingWeight = 0;
            exitIdx = k;
            outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 || hitBe ? 'BE' : 'LOSS');
            exitReason = hitLiq1 ? 'ESCADA_HTF' : (hitBe ? 'BREAK_EVEN_0X0' : 'STOP_LOSS');
            break;
          }
        } else if (beEnabled && !hitLiq1 && reached(favP, liq1)) {
          hitLiq1 = true;
          const w1 = beTriggerPct > 0 ? 0.15 : (isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25));
          realizedPctWeighted += w1 * pctMove(liq1);
          remainingWeight -= w1;
          if ((beStopPrice - activeStop) * dir > 0) activeStop = beStopPrice;
        }

        if (surfMode === 'LIQ_TARGETS' && hitLiq1 && reached(favP, liq2)) {
          realizedPctWeighted += remainingWeight * pctMove(liq2);
          remainingWeight = 0;
          exitIdx = k;
          outcome = 'WIN';
          exitReason = 'LIQ2_POOL';
          break;
        }
        if (!isMegaRunner && reached(favP, target)) {
          realizedPctWeighted += remainingWeight * pctMove(target);
          remainingWeight = 0;
          exitIdx = k;
          outcome = 'WIN';
          exitReason = 'TARGET_MAX';
          break;
        }

        // 3. Manutenção pelo Tempo Superior (15m/1h) + Saída Rápida Reativada na Killzone de Liquidez
        if (surfLadderMode ? hitBe : hitLiq1) {
          if (!surfLadderMode && !hitLiq2 && reached(favP, liq2)) {
            hitLiq2 = true;
            poolSwept = true;
            if (!surfLadderMode && (surfMode === 'CHANDELIER_CLIMAX' || isMegaRunner)) {
              const w2 = isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25);
              realizedPctWeighted += w2 * pctMove(liq2);
              remainingWeight -= w2;
            }
            const lockProf = entry + (liq1 - entry) * (isMegaRunner ? 0.95 : 0.90);
            if ((lockProf - activeStop) * dir > 0) activeStop = lockProf;
          }

          if (!surfLadderMode && reached(favP, target * (dir === 1 ? 0.999 : 1.001))) poolSwept = true;

          // Pivô estrutural de Tempo Superior (15m/1h) para segurar o trade sem violinar em ruído de 1m/5m
          const htfPivot = dir === 1
            ? (fut.htfNewPivotLow ?? (hitLiq2 ? fut.newPivotLow : null))
            : (fut.htfNewPivotHigh ?? (hitLiq2 ? fut.newPivotHigh : null));
          const microPivot = dir === 1 ? fut.newPivotLow : fut.newPivotHigh;
          const isVacuum = dir === 1 ? fut.liquidityVacuumTop : fut.liquidityVacuumBottom;
          const isInstExh = dir === 1 ? fut.institutionalExhaustionTop : fut.institutionalExhaustionBot;
          const isClimax = dir === 1
            ? (fut.rsi >= 79 && (fut.close < fut.open || fut.upperWickPct >= 0.45))
            : (fut.rsi <= 21 && (fut.close > fut.open || fut.lowerWickPct >= 0.45));

          if (isFractalMtf) {
            // Sobe Stop apenas abaixo de limpeza Reload LPS/LPSY ou pivô confirmado do 15m/1h
            const sweptDone = dir === 1 ? fut.wyckoffReaccumSweepLps : fut.wyckoffRedistSweepLpsy;
            const sweepAnchor = dir === 1 ? fut.postSweepAnchorLow : fut.postSweepAnchorHigh;
            if (sweptDone && Number.isFinite(sweepAnchor) && (sweepAnchor - entry) * dir > 0) {
              improveStop(sweepAnchor - dir * fut.atr * 0.20, fut.close);
            }
            if (htfPivot && (htfPivot - entry) * dir > 0) {
              improveStop(htfPivot - dir * fut.atr * 0.25, fut.close);
            }

            // Surf oficial: saída rápida somente na killzone e com pelo menos 2 dos 4 sinais.
            if (surfLadderMode) {
              const wick = dir === 1 ? Number(fut.upperWickPct || 0) : Number(fut.lowerWickPct || 0);
              const tps = Number(fut.tpsJumpRatio || 1);
              const wickHft = wick >= 0.42 && (tps >= 1.6 || Number(fut.trdLvl || 0) >= 3);
              const oiStopped = dir === 1
                ? !(fut.newMoneyOiBull ?? fut.oiGreenBull)
                : !fut.oiGreenBear;
              const lsrTrend = Number(fut.lsrTrend ?? fut.lsrTrend5m ?? 0);
              const rsiHot = Number(fut.rsi || 50);
              const retailClimax = dir === 1 ? (lsrTrend >= 0.45 && rsiHot >= 74) : (lsrTrend <= -0.45 && rsiHot <= 26);
              const priorStructure = features.slice(Math.max(0, k - 3), k);
              const localStructureLoss = priorStructure.length >= 3 && (
                dir === 1
                  ? fut.close < Math.min(...priorStructure.map((bar) => bar.low))
                  : fut.close > Math.max(...priorStructure.map((bar) => bar.high))
              );
              const microLoss = Boolean(fut.microLoss1m || fut.microStructureLost1m || localStructureLoss);
              const exhaustionCount = [wickHft, oiStopped, retailClimax, microLoss].filter(Boolean).length;
              const fli = Number(fut.fliRatio);
              const fliVacuum = Number.isFinite(fli) && (dir === 1 ? fli < 0.75 : (1 / Math.max(0.05, fli)) < 0.75);
              const poolLevels = dir === 1 ? (fut.poolsAbove || []) : (fut.poolsBelow || []);
              const poolConsumed = poolLevels.some((level) => {
                const price = Number(level);
                if (!Number.isFinite(price) || price <= 0) return false;
                return dir === 1 ? fut.high >= price * 0.999 : fut.low <= price * 1.001;
              });
              const inKillzone = poolConsumed || fliVacuum || (favMoveR >= 2.6 && isVacuum);
              if (inKillzone && exhaustionCount >= Number(cfg.surfKillzoneExhaustionCount ?? 2)) {
                realizedPctWeighted += remainingWeight * pctMove(fut.close);
                remainingWeight = 0;
                exitIdx = k;
                outcome = 'WIN';
                exitReason = 'KILLZONE_SURF_2_DE_4';
                break;
              }
            } else {
              const inKillzone = poolSwept || (favMoveR >= 2.6 && isVacuum);
              const oiFading = dir === 1
                ? !(fut.newMoneyOiBull ?? fut.oiGreenBull)
                : !fut.oiGreenBear;
              const fastExhaustion = dir === 1
                ? ((isVacuum || isInstExh || isClimax) && (fut.close < fut.open || (fut.upperWickPct || 0) >= 0.40 || oiFading))
                : ((isVacuum || isInstExh || isClimax) && (fut.close > fut.open || (fut.lowerWickPct || 0) >= 0.40 || oiFading));
              if (inKillzone && fastExhaustion) {
                realizedPctWeighted += remainingWeight * pctMove(fut.close);
                remainingWeight = 0;
                exitIdx = k;
                outcome = 'WIN';
                exitReason = 'KILLZONE_LIQUIDEZ';
                break;
              }
            }
          } else if (isLiqStep) {
            const sweptDone = dir === 1 ? (fut.wyckoffReaccumSweepLps || fut.wyckoffSpringBull) : (fut.wyckoffRedistSweepLpsy || fut.wyckoffUtadBear);
            const sweepAnchor = dir === 1 ? fut.postSweepAnchorLow : fut.postSweepAnchorHigh;
            if (sweptDone && Number.isFinite(sweepAnchor) && (sweepAnchor - entry) * dir > 0) {
              improveStop(sweepAnchor - dir * fut.atr * 0.16, fut.close);
            }
            if (hitLiq2 && htfPivot && (htfPivot - liq1) * dir > 0) {
              improveStop(htfPivot - dir * fut.atr * 0.28, fut.close);
            }
            if (favMoveR >= 2.8 && (isVacuum || isInstExh)) {
              if (favMoveR >= 5.2 && (dir === 1 ? fut.close < fut.open : fut.close > fut.open)) {
                realizedPctWeighted += remainingWeight * pctMove(fut.close);
                remainingWeight = 0;
                exitIdx = k;
                outcome = 'WIN';
                exitReason = 'VACUO_TOPO_LIQ';
                break;
              }
              improveStop((dir === 1 ? fut.low : fut.high) - dir * fut.atr * 0.12, fut.close);
            }
          } else if (isMegaRunner) {
            if (!surfLadderMode && !hitLiq3 && reached(favP, target)) {
              hitLiq3 = true;
              realizedPctWeighted += 0.20 * pctMove(target);
              remainingWeight -= 0.20;
              if ((liq2 - activeStop) * dir > 0) activeStop = liq2;
            }
            const extremeClimax = dir === 1
              ? (fut.rsi >= 83 && fut.close < fut.open && (fut.upperWickPct || 0) >= 0.45)
              : (fut.rsi <= 17 && fut.close > fut.open && (fut.lowerWickPct || 0) >= 0.45);
            if ((favMoveR >= 5.0 && isInstExh) || (favMoveR >= 7.5 && extremeClimax)) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0;
              exitIdx = k;
              outcome = 'WIN';
              exitReason = 'CLIMAX_MEGA_WAVE';
              break;
            }
            if (hitLiq2) {
              if (!surfLadderMode) improveStop(peakFavPrice - dir * fut.atr * (hitLiq3 ? 2.65 : 3.05), fut.close);
              if (htfPivot && (htfPivot - liq1) * dir > 0) improveStop(htfPivot - dir * fut.atr * 0.30, fut.close);
            }
          } else if (surfMode === 'CHANDELIER_CLIMAX') {
            if (favMoveR >= 4.2 && isClimax) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0;
              exitIdx = k;
              outcome = 'WIN';
              exitReason = 'CLIMAX_CHANDELIER';
              break;
            }
            if (hitLiq2) improveStop(peakFavPrice - dir * fut.atr * 2.25, fut.close);
            const piv = htfPivot || microPivot;
            if (piv && (piv - entry) * dir > 0) improveStop(piv - dir * fut.atr * 0.20, fut.close);
          } else if (surfMode === 'HL_TRAIL') {
            const piv = htfPivot || microPivot;
            if (piv && (piv - entry) * dir > 0) improveStop(piv - dir * fut.atr * 0.20, fut.close);
          } else if (surfMode === 'EMA21_TRAIL') {
            const refEma = fut.htfEmaSlow ?? fut.ema21;
            if (favMoveR >= 2.0 && Number.isFinite(refEma) && (dir === 1 ? fut.close < refEma : fut.close > refEma)) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0;
              exitIdx = k;
              outcome = realizedPctWeighted > 0.25 ? 'WIN' : 'BE';
              exitReason = 'HTF_EMA_TRAIL';
              break;
            }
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

      const mfePct = Number(Math.max(0, pctMove(peakFavPrice)).toFixed(2));
      const rawPricePct = Number((realizedPctWeighted - cfg.totalCostPct).toFixed(2));
      const resultPct = Number(Math.max(-100, rawPricePct * leverage).toFixed(2));
      if (outcome !== 'OPEN') lastExitIdx = Math.max(i + 1, Math.min(exitIdx, i + 18));

      if (outcome === 'WIN') {
        wins++;
        grossWinPct += Math.max(0, resultPct);
        if (resultPct > maxWavePct) maxWavePct = resultPct;
        if (i >= oosSplitIdx) { oosWins++; oosNetPct += resultPct; oosUnlevNet += rawPricePct; }
      } else if (outcome === 'LOSS') {
        losses++;
        grossLossPct += Math.abs(Math.min(0, resultPct));
        if (i >= oosSplitIdx) { oosLosses++; oosNetPct += resultPct; oosUnlevNet += rawPricePct; }
      } else if (outcome === 'BE') {
        scratches++;
        if (i >= oosSplitIdx) { oosNetPct += resultPct; oosUnlevNet += rawPricePct; }
      }

      if (outcome !== 'OPEN') {
        netReturnPct += resultPct;
        unlevNetSum += rawPricePct;
        equityCurve = Number((equityCurve + resultPct).toFixed(2));
        if (equityCurve > peakEquity) peakEquity = equityCurve;
        const dd = peakEquity - equityCurve;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        equityCurvePts.push({ time: features[exitIdx]?.time || f.time, equityPct: equityCurve });
      }

      const tpsJump = Number(f.tpsJumpRatio) || 1;
      const setupTag = (f.boxSweepReclaimUp || f.boxSweepRejectDown || f.wyckoffSpringBull) ? `SWEEP➔🚀 ${tpsJump.toFixed(1)}x`
        : f.wyckoffReaccumSweepLps ? `RELOAD➔🚀 ${tpsJump.toFixed(1)}x`
        : (f.rangeReleaseUp || f.rangeReleaseDown) ? `BOX➔🚀 ${tpsJump.toFixed(1)}x`
        : (f.tlFlipBull || f.tlFlipBear) ? `TL ${tpsJump.toFixed(1)}x`
        : f.coiledFuel ? `COIL ${tpsJump.toFixed(1)}x`
        : (tpsJump >= 2.0 || (f.trdLvl || 0) >= 3) ? `IGN ${tpsJump.toFixed(1)}x` : 'IGN';

      signals.push({
        idx: i,
        time: f.time,
        exitTime: features[exitIdx]?.time || f.time,
        inOutSample: i >= oosSplitIdx ? 'OOS' : 'IS',
        side,
        setupTag,
        entry,
        stop,
        surfPreset: surfLadderMode ? 'FRACTAL_MTF_ROOT_SURF' : surfMode,
        surfStage: surfLadderMode ? (enteredMegaSurf ? 4 : (hitLiq2 ? 3 : (hitLiq1 ? 2 : (hitBe ? 1 : 0)))) : null,
        partialStage: surfLadderMode ? (hitLiq2 ? 2 : (hitLiq1 ? 1 : 0)) : null,
        liq1,
        liq2,
        target,
        leverage,
        outcome,
        exitReason,
        mfePct,
        rawPricePct,
        resultPct,
        featureSnap: f
      });
    }

    const closedCount = wins + losses;
    const totalExec = closedCount + scratches;
    const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 100) : 0;
    const oosClosed = oosWins + oosLosses;
    const oosWinRate = oosClosed > 0 ? Math.round((oosWins / oosClosed) * 100) : 0;
    const expectancyPct = totalExec > 0 ? Number((netReturnPct / totalExec).toFixed(2)) : 0;
    const unlevExpectancy = totalExec > 0 ? (unlevNetSum / totalExec) : 0;
    const unlevDd = maxDrawdownPct / leverage;
    const profitFactor = grossLossPct > 0.05 ? Number((grossWinPct / grossLossPct).toFixed(2)) : (grossWinPct > 0 ? 9.9 : 0);

    // Score Anti-Ilusão (normalizado sem inflação artificial de 10x: bloqueia falsos 100% de 1 único trade c/ OOS = 0%)
    let samplePenalty = 0;
    if (totalExec === 0) samplePenalty = -220;
    else if (totalExec === 1) samplePenalty = oosClosed > 0 ? -95 : -165;
    else if (totalExec === 2) samplePenalty = oosUnlevNet > 0 ? -20 : -72;
    else if (totalExec < 4) samplePenalty = -10;

    const oosEdgeBonus = oosClosed > 0
      ? (oosUnlevNet > 0 ? Math.min(42, 16 + oosUnlevNet * 3.2 + oosWinRate * 0.22) : (oosUnlevNet * 4.2 - 18))
      : -24;

    const assertScore = winRate * 0.90 +
      (oosClosed > 0 ? oosWinRate * 0.40 : 0) +
      (winRate >= 75 && closedCount >= 3 ? 18 : winRate >= 64 ? 8 : winRate < 50 ? -22 : 0);

    const rankScore = Number((
      unlevNetSum * 2.6 +
      assertScore +
      unlevExpectancy * 12.0 +
      Math.min(6, profitFactor) * 10.5 +
      oosEdgeBonus -
      unlevDd * 2.4 +
      samplePenalty +
      (isFractalMtf ? 3.5 : 0)
    ).toFixed(1));

    return {
      id: strategy.id,
      strategy,
      signals,
      equityCurve: equityCurvePts,
      stats: {
        wins,
        losses,
        scratches,
        totalExec,
        winRate,
        oosWins,
        oosLosses,
        oosWinRate,
        oosNetPct: Number(oosNetPct.toFixed(2)),
        expectancyPct,
        netReturnPct: Number(netReturnPct.toFixed(2)),
        maxWavePct: Number(maxWavePct.toFixed(2)),
        maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
        profitFactor,
        leverage,
        stopMode: cfg.stopMode,
        beTriggerPct,
        rankScore
      }
    };
  }

  return { mapPostEntryWaveLevels, simulateStrategy };
});

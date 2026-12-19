(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosFeature16 = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  // Versões preservam os formatos e pesos dos modelos e históricos existentes.
function createCanonicalEncoder({ clamp }) {
function encodeCanonicalVec16(f) {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const isBtc = f.symbol === 'BTCUSDT';
    const expBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const oiScore = f.shortCoveringOnly
      ? -0.25
      : ((f.newMoneyOiBull ?? f.oiGreenBull) ? 0.70 : -0.45) + (f.cvdBullConfirmed ? 0.22 : 0);
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.15 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.25) / 1.8));

    return [
      clamp(oiScore),
      clamp(f.lsrGreenBull ? 0.72 : -0.45),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5) + (f.heldHigherLowVsBtc ? 0.25 : 0)),
      clamp(sweepReload),
      clamp((f.rangeReleaseUp && !f.inDecisionZone ? 0.75 : (f.inDecisionZone ? -0.45 : 0)) + ((f.closePos || 0.5) >= 0.62 ? 0.25 : -0.20)),
      clamp(f.noBullRejectWick ? 0.60 : -0.65),
      clamp(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (Number(f.distFromBaseAtr) || 1.5) / 2.3)),
      clamp(Math.tanh((Number(f.exp) || 0) / 5.0)),
      clamp(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 73 ? -0.90 : 0.20),
      clamp(f.btcRegimeOkBull && f.fundingSafeBull ? 0.75 : -0.65),
      clamp(liqCorridor),
      clamp(Math.tanh(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
      clamp((Number(f.ema) || 0) / 6)
    ];
  }
  return encodeCanonicalVec16;
}

function createContextEncoder({ root, clamp }) {
function encodeCanonical16(f) {
    if (root.EncryptosFuturesEnhancer?.encodeCanonicalVec16) {
      return root.EncryptosFuturesEnhancer.encodeCanonicalVec16(f);
    }
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const expBtc = f.symbol === 'BTCUSDT' ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.15 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.25) / 1.8));

    return [
      clamp((f.oiGreenBull ? 0.68 : -0.45) + (f.cvdBullConfirmed ? 0.24 : 0)),
      clamp((f.lsrGreenBull ? 0.72 : -0.45) + (f.negativeFundingSqueeze ? 0.22 : 0)),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5) + (f.heldHigherLowVsBtc ? 0.25 : 0)),
      clamp(sweepReload),
      clamp((f.rangeReleaseUp && !f.inDecisionZone ? 0.75 : (f.inDecisionZone ? -0.45 : 0)) + ((f.closePos || 0.5) >= 0.62 ? 0.25 : -0.20)),
      clamp(f.noBullRejectWick ? 0.60 : -0.65),
      clamp(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (Number(f.distFromBaseAtr) || 1.5) / 2.3)),
      clamp(Math.tanh((Number(f.exp) || 0) / 5.0)),
      clamp(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 73 ? -0.90 : 0.20),
      clamp(f.btcRegimeOkBull && f.fundingSafeBull ? 0.75 : -0.65),
      clamp(liqCorridor),
      clamp(Math.tanh(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
      clamp((Number(f.ema) || 0) / 6)
    ];
  }
  return encodeCanonical16;
}

function createBrainEncoder({ clamp }) {
function encodeEngineFeature16(f) {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const isBtc = f.symbol === 'BTCUSDT';
    const expBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.15 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.35) / 1.8));

    return [
      clamp((f.oiGreenBull ? 0.65 : -0.45) + (f.cvdBullConfirmed ? 0.25 : 0)),
      clamp(f.lsrGreenBull ? 0.72 : -0.45),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5)),
      clamp(sweepReload),
      clamp((f.rangeReleaseUp ? 0.75 : 0) + ((f.closePos || 0.5) >= 0.62 ? 0.25 : -0.25)),
      clamp(f.noBullRejectWick ? 0.60 : -0.65),
      clamp(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (Number(f.distFromBaseAtr) || 1.5) / 2.3)),
      clamp(Math.tanh((Number(f.exp) || 0) / 5.0)),
      clamp(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 73 ? -0.90 : 0.20),
      clamp(f.btcRegimeOkBull && f.fundingSafeBull ? 0.75 : -0.65),
      clamp(liqCorridor),
      clamp(Math.tanh(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
      clamp((Number(f.ema) || 0) / 6)
    ];
  }
  return encodeEngineFeature16;
}

function createDnaEncoder({ clamp, tanhSafe }) {
function encodeFeatureToDna16(f, side = 'LONG') {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const isLong = side !== 'SHORT';
    const dir = isLong ? 1 : -1;

    const oiBool = isLong ? f.oiGreenBull : f.oiGreenBear;
    const x0 = clamp((oiBool ? 0.65 : -0.45) + (f.cvdBullConfirmed && isLong ? 0.25 : 0) + (!isLong && f.cvdBearConfirmed ? 0.25 : 0));

    const lsrBool = isLong ? f.lsrGreenBull : f.lsrGreenBear;
    const x1 = clamp((lsrBool ? 0.70 : -0.45) + (f.negativeFundingSqueeze && isLong ? 0.30 : 0));

    const rngScore = ((Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0) - 2) / 3);
    const coilScore = Math.min(1, (f.coilDurationBars || 0) / 7);
    const x2 = clamp(rngScore * 0.55 + coilScore * 0.65 - 0.20);

    const tpsJump = Number(f.tpsJumpRatio) || 1;
    const trdLvlNorm = Math.min(1, (Number(f.trdLvl) || 0) / 4);
    const x3 = clamp(tanhSafe((tpsJump - 1.15) / 0.95) * 0.70 + trdLvlNorm * 0.45);

    const cvdSigned = (Number(f.cvdImb4Pct) || 0) * dir;
    const persist = isLong ? f.flowPersistenceBull : f.flowPersistenceBear;
    const x4 = clamp(tanhSafe(cvdSigned / 5.5) * 0.72 + (persist ? 0.28 : -0.20));

    const isBtc = f.symbol === 'BTCUSDT';
    const rawExpBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const hlBonus = (isLong && f.heldHigherLowVsBtc) ? 0.35 : 0;
    const x5 = clamp(tanhSafe((rawExpBtc * dir) / 4.5) * 0.75 + hlBonus);

    const sweepHit = isLong ? Boolean(f.boxSweepReclaimUp) : Boolean(f.boxSweepRejectDown);
    const favWick = isLong ? (Number(f.lowerWickPct) || 0) : (Number(f.upperWickPct) || 0);
    const x6 = clamp((sweepHit ? 0.85 : -0.15) + (favWick >= 0.26 ? 0.25 : 0));

    const relHit = isLong ? Boolean(f.rangeReleaseUp) : Boolean(f.rangeReleaseDown);
    const dispHit = isLong ? Boolean(f.trueDisplacementUp) : Boolean(f.trueDisplacementDown);
    const inBoxPenalty = f.inDecisionZone ? -0.55 : 0.15;
    const x7 = clamp((relHit ? 0.55 : 0) + (dispHit ? 0.45 : 0) + inBoxPenalty);

    const trapWick = isLong ? (Number(f.upperWickPct) || 0) : (Number(f.lowerWickPct) || 0);
    const noTrap = isLong ? Boolean(f.noBullRejectWick) : Boolean(f.noBearRejectWick);
    const x8 = clamp((noTrap ? 0.55 : -0.65) - (trapWick > 0.35 ? (trapWick - 0.35) * 1.4 : 0));

    const distAtr = isLong ? (Number(f.distFromBaseAtr) || 1.5) : (Number(f.distFromTopAtr) || 1.5);
    const x9 = clamp(1.0 - (distAtr / 2.2));

    const expSigned = (Number(f.exp) || 0) * dir;
    const expAccel = isLong ? Boolean(f.expRising) : Boolean(f.expFalling);
    const x10 = clamp(tanhSafe(expSigned / 5.0) * 0.72 + (expAccel ? 0.28 : -0.15));

    const rsi = Number(f.rsi) || 50;
    let x11 = 0;
    if (isLong) {
      x11 = (rsi >= 50 && rsi <= 68) ? 0.85 : (rsi > 68 && rsi <= 73) ? 0.25 : (rsi > 73) ? -0.90 : (rsi >= 43 ? 0.35 : -0.45);
    } else {
      x11 = (rsi <= 50 && rsi >= 32) ? 0.85 : (rsi < 32 && rsi >= 27) ? 0.25 : (rsi < 27) ? -0.90 : (rsi <= 57 ? 0.35 : -0.45);
    }

    const btcOk = isLong ? Boolean(f.btcRegimeOkBull) : Boolean(f.btcRegimeOkBear);
    const fundOk = isLong ? Boolean(f.fundingSafeBull) : Boolean(f.fundingSafeBear);
    const x12 = clamp((btcOk ? 0.50 : -0.60) + (fundOk ? 0.45 : -0.75));

    const roomAtr = isLong ? (Number(f.roomToResAtr) || 2) : (Number(f.roomToSupAtr) || 2);
    const x13 = clamp(tanhSafe((roomAtr - 1.35) / 1.8));

    const volR = Number(f.volRatio) || 1;
    const x14 = clamp(tanhSafe((volR - 1.0) / 1.1));

    const emaSigned = (Number(f.ema) || 0) * dir;
    const x15 = clamp(emaSigned / 6);

    return [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15].map((n) => Number(n.toFixed(3)));
  }
  return encodeFeatureToDna16;
}

function encodeTrainerVec16({ oiBull, cvdPct, lsrBull, rngLvl, tpsJump, posBars, expBtc, sweepUp, lowerWick, releaseUp, closePos, upperWick, distBaseAtr, expUsd, rsi, i, btcOk, roomAtr, volRatio, emaScore }, clamp) {
  return [
      clamp((oiBull ? 0.65 : -0.45) + (cvdPct >= 2.2 ? 0.25 : 0)),
      clamp(lsrBull ? 0.72 : -0.45),
      clamp(((rngLvl - 2) / 3) * 0.85),
      clamp(Math.tanh((tpsJump - 1.15) / 0.95)),
      clamp(Math.tanh(cvdPct / 5.5) * 0.72 + (posBars >= 3 ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5)),
      clamp((sweepUp ? 0.85 : -0.15) + (lowerWick >= 0.26 ? 0.20 : 0)),
      clamp((releaseUp ? 0.75 : 0) + (closePos >= 0.62 ? 0.25 : -0.25)),
      clamp((upperWick <= 0.40 && closePos >= 0.55 ? 0.60 : -0.65)),
      clamp(1.0 - distBaseAtr / 2.3),
      clamp(Math.tanh(expUsd / 5.0)),
      clamp(rsi[i] >= 48 && rsi[i] <= 68 ? 0.85 : rsi[i] > 73 ? -0.90 : 0.20),
      clamp(btcOk ? 0.75 : -0.65),
      clamp(Math.tanh((roomAtr - 1.35) / 1.8)),
      clamp(Math.tanh((volRatio - 1.0) / 1.1)),
      clamp(emaScore / 6)
    ];
}

function encodeSessionVec16({ norm6, maxRng, oiTr5, e5, cooledNow, lsrTr5, stg, e1, rsi5, btcExp, tpsR, em5 }, clamp1) {
  return [
          norm6[0], norm6[1], clamp1((maxRng - 2) / 3), norm6[3],
          clamp1(oiTr5 > 0 && e5 > 0 ? 0.65 : -0.25), norm6[4],
          clamp1((maxRng >= 4 || cooledNow) && lsrTr5 < -0.5 ? 0.82 : 0.10),
          clamp1(stg === 3 ? 0.85 : 0.15), clamp1(e1 >= 0 ? 0.55 : -0.45),
          clamp1(rsi5 <= 64 ? 0.75 : 0.15), clamp1(Math.tanh(e5 / 5.0)), norm6[5],
          clamp1(btcExp['5m'] >= -1.5 ? 0.65 : -0.35), 0.55,
          clamp1(Math.tanh((tpsR - 1.0) / 1.1)), clamp1(em5 / 6)
        ];
}

  return { createCanonicalEncoder, createContextEncoder, createBrainEncoder, createDnaEncoder, encodeTrainerVec16, encodeSessionVec16 };
});

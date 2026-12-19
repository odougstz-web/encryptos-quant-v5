'use strict';

// Historical Super Panel v1.4 LONG triggers from commit 448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20.
// This module never reserves a position; the historical motor consumed an
// observed live bar, not a closed execution receipt. Keep both concepts apart.
const REFERENCE_COMMIT = '448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20';
const BUCKET_META = {
  E1_WAVE_START: {engineKey:'E1_BOX_IGNITION'},
  E2_PULLBACK: {engineKey:'E2_RELOAD_INCUBATOR'},
  E3_NEW_OPPORTUNITY: {engineKey:'E3_SWEEP_LTB'},
};
const clamp = (v, lo, hi) => !Number.isFinite(Number(v)) ? lo : (v < lo ? lo : (v > hi ? hi : v));

function evaluateLegacyLongEntry(input = {}) {
  const { candidate, fClosed, fLive, closedBar, liveBar, curPx, boxHigh,
    effDistBaseAtr, closedTaker, ema21, distEma29Pct, anyLtbBroken,
    lowerWickPct, plan4h, derivedEb, hftJump, candleShieldVeto } = input;
  if (input.side !== 'LONG') return {status:'NOT_COMPARABLE',reason:'LEGACY_LONG_ONLY'};
  if (!candidate?.accum || !closedBar || !liveBar ||
      ![curPx,boxHigh,effDistBaseAtr,closedTaker,ema21,distEma29Pct,lowerWickPct,derivedEb,hftJump,
        closedBar.open,closedBar.close,liveBar.open,liveBar.close].every(Number.isFinite)) {
    return {status:'NOT_COMPARABLE',reason:'LEGACY_INPUTS_MISSING'};
  }
    var triadPowerConfirmed = Boolean(
      candidate.bucketState === 'TRIGGERED' &&
      candidate.oiEff >= 0.35 &&
      derivedEb > 0 &&
      (hftJump >= 1.22 || candidate.maxTl >= 1 || candidate.trMin1 >= 750)
    );

    // Pontuação e Gatilhos das 3 Engines alinhados às 3 Gavetas
    var releaseNow = Boolean(
      (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp)) ||
      (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp)) ||
      (candidate.hasSolidCause && (curPx >= boxHigh * 0.999 || closedBar.close > closedBar.open) && effDistBaseAtr <= 2.45)
    );
    var scoreE1 = clamp(Math.round(
      36 + (candidate.bucket === 'E1_WAVE_START' ? 16 : 0) + (candidate.accum.maxRng >= 3 ? 16 : 0) +
      (releaseNow ? 15 : 0) + (triadPowerConfirmed ? 12 : 0) + (candidate.lsrSqueezeActive ? 6 : 2)
    ), 15, 99);
    var triggerE1 = Boolean(!candleShieldVeto && triadPowerConfirmed && (candidate.bucket === 'E1_WAVE_START' || candidate.hasSolidCause) && releaseNow && (closedTaker >= 1.04 || liveBar.close > closedBar.close));

    var nearDynamicEmas = distEma29Pct >= -2.0 && distEma29Pct <= 3.6;
    var reloadSignal = Boolean(
      (fClosed && fClosed.wyckoffReaccumSweepLps) || (fLive && fLive.wyckoffReaccumSweepLps) ||
      (nearDynamicEmas && (closedBar.close > closedBar.open || liveBar.close > liveBar.open) && curPx >= ema21 * 0.997)
    );
    var scoreE2 = clamp(Math.round(
      36 + (candidate.bucket === 'E2_PULLBACK' ? 18 : 0) + (nearDynamicEmas ? 15 : 0) +
      (reloadSignal ? 14 : 0) + (triadPowerConfirmed ? 12 : 0) + (plan4h && plan4h.hasHigherLow ? 6 : 0)
    ), 15, 99);
    var triggerE2 = Boolean(!candleShieldVeto && triadPowerConfirmed && reloadSignal);

    var springOr2ndWave = Boolean(
      anyLtbBroken ||
      (fClosed && (fClosed.wyckoffSpringBull || fClosed.boxSweepReclaimUp)) ||
      (fLive && (fLive.wyckoffSpringBull || fLive.boxSweepReclaimUp)) ||
      (candidate.bucket === 'E3_NEW_OPPORTUNITY' && (releaseNow || lowerWickPct >= 24) && closedBar.close > closedBar.open)
    );
    var scoreE3 = clamp(Math.round(
      36 + (candidate.bucket === 'E3_NEW_OPPORTUNITY' ? 18 : 0) + (anyLtbBroken ? 22 : 0) +
      (springOr2ndWave ? 14 : 0) + (triadPowerConfirmed ? 12 : 0)
    ), 15, 99);
    var triggerE3 = Boolean(!candleShieldVeto && triadPowerConfirmed && springOr2ndWave);

    var candidatesE = [
      { key: 'E1_BOX_IGNITION', score: scoreE1, triggered: triggerE1 },
      { key: 'E2_RELOAD_INCUBATOR', score: scoreE2, triggered: triggerE2 },
      { key: 'E3_SWEEP_LTB', score: scoreE3, triggered: triggerE3 }
    ];
    var prefEngineKey = (BUCKET_META[candidate.bucket] && BUCKET_META[candidate.bucket].engineKey) || candidate.preEngine;
    candidatesE.sort(function (a, b) {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      if (a.key === prefEngineKey && b.score - a.score <= 6) return -1;
      if (b.key === prefEngineKey && a.score - b.score <= 6) return 1;
      return b.score - a.score;
    });
    var winner = candidatesE[0];


    // The original final shield could also be set by a measured ASK wall.
    const finalShield = input.finalShieldVeto || candleShieldVeto || null;
    var readyToEnter = Boolean(candidate.bucketState === 'TRIGGERED' && winner.triggered && !finalShield);
    return {status:readyToEnter?'LEGACY_TRIGGERED':'LEGACY_WAIT', referenceCommit:REFERENCE_COMMIT,
      readyToEnter, finalShield, winner, candidates:candidatesE,
      scores:{E1:scoreE1,E2:scoreE2,E3:scoreE3}, triadPowerConfirmed,
      releaseNow,reloadSignal,springOr2ndWave};
}

module.exports = {REFERENCE_COMMIT,evaluateLegacyLongEntry};

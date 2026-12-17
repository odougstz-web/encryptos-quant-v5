(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosE123Decision = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STRATEGY_KEYS = Object.freeze({
    E1: 'E1_BOX_IGNITION',
    E2: 'E2_RELOAD_INCUBATOR',
    E3: 'E3_SWEEP_LTB'
  });

  function n(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function classifyBucket(input = {}) {
    const side = String(input.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    const sign = side === 'SHORT' ? -1 : 1;
    const accum = input.accum || {};
    const hft = input.hft || {};
    const session = input.session || {};
    const oi = n(input.oiEff) * sign;
    const oi4h = n(input.oiTr4h) * sign;
    const eb5 = n(input.eb5) * sign;
    const eb15 = n(input.eb15) * sign;
    const eb1h = n(input.eb1h) * sign;
    const eb4h = n(input.eb4h) * sign;
    const eb1d = n(input.eb1d) * sign;
    const exp5 = n(input.exp5) * sign;
    const exp1 = n(input.exp1) * sign;
    const lsr = n(input.lsr5, 1.35);
    const lsrTr5 = n(input.lsrTr5);
    const lsrTr4h = n(input.lsrTr4h);
    const directionalRsi = side === 'SHORT' ? 100 - n(input.rsi5, 50) : n(input.rsi5, 50);
    const hasNullExp = Boolean(input.hasNullExp);
    const maxRng = n(accum.maxRng);
    const r5 = n(accum.r5);
    const hasHtfAccum = Boolean(accum.hasHtfAccum);

    const hftAlive = n(hft.trMin1) >= 550 || n(hft.tpsRatio) >= 1.25 ||
      (n(hft.maxTl) >= 1 && n(hft.trMin1) >= 300);
    const lsrSqueeze = side === 'SHORT'
      ? (lsr >= 1.85 || lsrTr5 > 0.5 || lsrTr4h >= 25)
      : (lsr <= 1.15 || lsrTr5 < -0.5 || lsrTr4h <= -25);
    const btcAndTrendTriggerOk = hasNullExp
      ? (oi >= 5.0 && lsrSqueeze)
      : (eb5 > 0 && (exp5 > 0 || exp1 > 0.25));
    const tridentTriggered = Boolean(hftAlive && oi >= 0.35 && btcAndTrendTriggerOk && directionalRsi <= 75);

    const hadFirstShot = Boolean(
      n(input.chg1d) * sign >= 12.0 || eb4h >= 25.0 || eb1d >= 80.0 ||
      n(hft.trades1D) >= 2200000 || n(session.hEb) * sign >= 3 ||
      n(session.pkEb) * sign >= 4.0
    );
    const hasSolidCause = Boolean(
      hasHtfAccum || (r5 >= 4 && hadFirstShot) || n(session.hRng) >= 4 ||
      (hasNullExp && oi4h >= 40)
    );
    const macroAlive = Boolean(oi4h >= 15 && (eb1h > 0 || eb4h >= 8 || hasNullExp));

    let bucket = null;
    let bucketState = null;
    let armingHint = '';

    if ((hasHtfAccum || (hasNullExp && oi4h >= 40)) && hadFirstShot) {
      if (tridentTriggered) {
        bucket = 'E3_NEW_OPPORTUNITY';
        bucketState = 'TRIGGERED';
      } else if (macroAlive && directionalRsi >= 30 && directionalRsi <= 60) {
        bucket = 'E3_NEW_OPPORTUNITY';
        bucketState = 'ARMING';
        armingHint = '2º Andar (' + String(accum.label || 'MTF') + ') · Aguardar LTB + OI 5m';
      }
    }

    if (!bucket) {
      if (tridentTriggered && !hasHtfAccum && r5 < 3) {
        bucket = 'E2_PULLBACK';
        bucketState = 'TRIGGERED';
      } else if (!tridentTriggered && hftAlive && (eb15 >= 3.0 || eb5 >= 2.5) &&
        eb1h > 0 && oi4h >= 15 && directionalRsi >= 38 && directionalRsi <= 62) {
        bucket = 'E2_PULLBACK';
        bucketState = 'ARMING';
        armingHint = 'Respiro na Média · Aguardar OI 5m voltar';
      }
    }

    if (!bucket) {
      if ((maxRng >= 3 || hasNullExp) && tridentTriggered) {
        bucket = 'E1_WAVE_START';
        bucketState = 'TRIGGERED';
      } else if (maxRng >= 3 && oi >= 0.35 &&
        (eb15 > 0 || eb1h > 0 || (side === 'LONG' ? lsr <= 1.25 : lsr >= 1.75)) && directionalRsi <= 62) {
        bucket = 'E1_WAVE_START';
        bucketState = 'ARMING';
        armingHint = 'Absorvendo em ' + String(accum.label || 'MTF') + ' · Aguardar confirmação de fluxo';
      }
    }

    return {
      side, bucket, bucketState, armingHint, hftAlive, lsrSqueeze,
      btcAndTrendTriggerOk, tridentTriggered, hadFirstShot, hasSolidCause,
      macroAlive, directionalRsi
    };
  }

  function evaluateEngines(input = {}) {
    const side = String(input.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    const sign = side === 'SHORT' ? -1 : 1;
    const bucket = input.bucket;
    const bucketState = input.bucketState;
    const hftJump = n(input.hftJump, 1);
    const oiEff = n(input.oiEff) * sign;
    const derivedEb = n(input.derivedEb) * sign;
    const maxTl = n(input.maxTl);
    const trMin1 = n(input.trMin1);
    const candidate = input.candidate || {};
    const accum = input.accum || {};
    const scoresIn = input.scores || {};
    const triadPowerConfirmed = Boolean(
      bucketState === 'TRIGGERED' && oiEff >= 0.35 && derivedEb > 0 &&
      (hftJump >= 1.22 || maxTl >= 1 || trMin1 >= 750)
    );
    const releaseNow = Boolean(input.releaseNow);
    const reloadSignal = Boolean(input.reloadSignal);
    const springOr2ndWave = Boolean(input.springOr2ndWave);
    const shielded = Boolean(input.candleShieldVeto);
    const closedTaker = n(input.closedTaker);
    const liveContinuation = Boolean(input.liveContinuation);
    const anyLtbBroken = Boolean(input.anyLtbBroken);
    const hasSolidCause = Boolean(input.hasSolidCause);
    const maxRng = n(accum.maxRng);
    const lsrSqueezeActive = Boolean(input.lsrSqueezeActive);
    const higherLow4h = Boolean(input.hasHigherLow4h);

    const scoreE1 = Math.max(15, Math.min(99, Math.round(
      36 + (bucket === 'E1_WAVE_START' ? 16 : 0) + (maxRng >= 3 ? 16 : 0) +
      (releaseNow ? 15 : 0) + (triadPowerConfirmed ? 12 : 0) + (lsrSqueezeActive ? 6 : 2)
    )));
    const scoreE2 = Math.max(15, Math.min(99, Math.round(
      36 + (bucket === 'E2_PULLBACK' ? 18 : 0) + (input.nearDynamicEmas ? 15 : 0) +
      (reloadSignal ? 14 : 0) + (triadPowerConfirmed ? 12 : 0) + (higherLow4h ? 6 : 0)
    )));
    const scoreE3 = Math.max(15, Math.min(99, Math.round(
      36 + (bucket === 'E3_NEW_OPPORTUNITY' ? 18 : 0) + (anyLtbBroken ? 22 : 0) +
      (springOr2ndWave ? 14 : 0) + (triadPowerConfirmed ? 12 : 0)
    )));

    const candidates = [
      { key: STRATEGY_KEYS.E1, bucket: 'E1', score: scoreE1, triggered: !shielded && triadPowerConfirmed &&
        (bucket === 'E1_WAVE_START' || hasSolidCause) && releaseNow && (closedTaker >= 1.04 || liveContinuation) },
      { key: STRATEGY_KEYS.E2, bucket: 'E2', score: scoreE2, triggered: !shielded && triadPowerConfirmed && reloadSignal },
      { key: STRATEGY_KEYS.E3, bucket: 'E3', score: scoreE3, triggered: !shielded && triadPowerConfirmed && springOr2ndWave }
    ];
    const preferred = String(input.preferredEngineKey || '');
    candidates.sort((a, b) => {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      if (a.key === preferred && b.score - a.score <= 6) return -1;
      if (b.key === preferred && a.score - b.score <= 6) return 1;
      return b.score - a.score;
    });
    const winner = candidates[0];
    return {
      triadPowerConfirmed, candidates, winner,
      scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      readyToEnter: Boolean(bucketState === 'TRIGGERED' && winner.triggered && !shielded)
    };
  }

  return { STRATEGY_KEYS, classifyBucket, evaluateEngines };
});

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

  function getEffectiveOiTrend(coin = {}) {
    const raw5 = coin['oi_trend:5m'] != null ? coin['oi_trend:5m'] : coin.oi_trend;
    const oi5 = raw5 == null || raw5 === '' ? null : Number(raw5);
    if (Number.isFinite(oi5) && oi5 !== 0) return oi5;
    const oi4h = n(coin['oi_trend:4h']);
    return Number((oi4h * 0.22).toFixed(2));
  }

  function extractHftMetrics(coin = {}) {
    const trMin1 = n(coin['trades_minute:1m']);
    const trMin5 = n(coin['trades_minute:5m']);
    const trMin30 = n(coin['trades_minute:30m']);
    const trades1D = n(coin['trades:1D']);
    const tps1Raw = n(coin['trades_second:1m'] != null ? coin['trades_second:1m'] : coin.trades_second);
    const tps5Raw = n(coin['trades_second:5m']);
    const tps30Raw = n(coin['trades_second:30m']);
    const tps1 = tps1Raw > 0 ? tps1Raw : (trMin1 > 0 ? trMin1 / 60 : 0);
    const tps5 = tps5Raw > 0 ? tps5Raw : (trMin5 > 0 ? trMin5 / 60 : tps1);
    const tps30 = tps30Raw > 0 ? tps30Raw : (trMin30 > 0 ? trMin30 / 60 : 0);
    const tps1dAvg = trades1D > 0 ? trades1D / 86400 : 0;
    const activeBurst = Math.max(tps1, tps5 * 0.92);
    const refs = [tps30, tps1dAvg, tps5].filter((value) => Number.isFinite(value) && value > 0);
    const calmBase = Math.max(0.30, refs.length ? Math.min(...refs) : (tps1 || 1));
    const preRatio = n(coin.__tpsRatio);
    const tpsRatio = Number(Math.max(preRatio, activeBurst / calmBase).toFixed(2));
    const maxTl = Math.max(
      n(coin['trades_level:1m']),
      n(coin['trades_level:5m']),
      n(coin['trades_level:15m']),
      n(coin['trades_level:1h'])
    );
    const effectiveTrMin1 = Math.round(trMin1 > 0 ? trMin1 : tps1 * 60);
    return {
      tps1: Number(tps1.toFixed(1)),
      trMin1: effectiveTrMin1,
      trades1D,
      tpsRatio,
      maxTl
    };
  }

  const EASSETS_RANGE_COLUMNS = Object.freeze({
    '1m':'rng1','5m':'rng5','15m':'rng15','30m':'rng30','1h':'rng1h','4h':'rng4h','1d':'rng1d'
  });

  // Preserve published eAssets values, including an explicit zero. Neither
  // neighbouring periods nor candle-derived compression fill a missing value.
  function readEassetsRangeLevels(coin = {}, columns = [], row = []) {
    if (!Array.isArray(columns)) columns = [];
    if (!Array.isArray(row)) row = [];
    const levels = {};
    const level = value => {
      if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.0+)?$/.test(value.trim()))) return null;
      const numeric = Number(value);
      return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
    };
    for (const [tf,col] of Object.entries(EASSETS_RANGE_COLUMNS)) {
      const direct = level(coin?.['range_level:'+tf]) ?? (tf === '1d' ? level(coin?.['range_level:1D']) : null);
      const index = columns.indexOf(col);
      const value = direct ?? (index >= 0 ? level(row[index]) : null);
      if (value !== null) levels[tf] = value;
    }
    return levels;
  }

  function describeEassetsRange(levels, tf) {
    const period = String(tf || '').toLowerCase();
    const level = Object.prototype.hasOwnProperty.call(EASSETS_RANGE_COLUMNS, period) ? levels?.[period] : null;
    return 'Range eAssets ' + period + ' · ' +
      (Number.isSafeInteger(level) && level >= 0 ? 'R' + level : 'não informado');
  }

  function describeUsdMTrigger(trigger) {
    if (trigger?.status === 'PASS') {
      if (trigger.triggerKind === 'SECOND_LEG_RECLAIM') return 'Gatilho USD-M · segunda pernada com nível defendido';
      const label = {E1:'rompimento fechado',E2:'reteste defendido',E3:'segunda caixa rompida'};
      const setup = trigger.setup || trigger.provenSetup;
      return 'Gatilho USD-M · ' + (Object.prototype.hasOwnProperty.call(label, setup) ? label[setup] : 'confirmado');
    }
    return trigger?.status === 'INSUFFICIENT_DATA'
      ? 'Gatilho USD-M · dados insuficientes' : 'Gatilho USD-M · não confirmado';
  }

  function extractMtfAccumulation(coin = {}) {
    const r5 = Math.round(Math.max(n(coin['range_level:5m']), n(coin['range_level:1m'])));
    const r15 = Math.round(Math.max(n(coin['range_level:15m']), n(coin['range_level:30m'])));
    const r1h = Math.round(n(coin['range_level:1h']));
    const rawR4h = Math.round(n(coin['range_level:4h']));
    const r1d = Math.round(n(coin['range_level:1D'] ?? coin['range_level:1d']));
    const r4h = Math.max(rawR4h, r1d);
    const maxRng = Math.max(r5, r15, r1h, r4h);
    const macroRange = Math.max(r1h, r4h);
    const triggerRange = Math.max(r5, r15);
    const hasHtfAccum = Boolean(r15 >= 3 || r1h >= 3 || r4h >= 3);
    const badges = [];
    if (r4h >= 3) badges.push('4H·R' + r4h);
    if (r1h >= 3) badges.push('1H·R' + r1h);
    if (r15 >= 3) badges.push('15M·R' + r15);
    if (!badges.length && r5 >= 3) badges.push('5M·R' + r5);
    const dominantTf = r4h >= 3 ? '4h' : (r1h >= 3 ? '1h' : (r15 >= 3 ? '15m' : (r5 >= 3 ? '5m' : 'none')));
    const dominantLvl = r4h >= 3 ? r4h : (r1h >= 3 ? r1h : (r15 >= 3 ? r15 : r5));
    return {
      r5, r15, r1h, r4h, r1d, rawR4h, maxRng, macroRange, triggerRange,
      hasHtfAccum, label: badges.length ? badges.join('+') : (maxRng ? 'R' + maxRng : 'Expansão Direta'),
      dominantTf, dominantLvl
    };
  }


  function firstDefinedE123(obj, keys) {
    for (const key of keys) {
      const value = obj && obj[key];
      if (value !== null && value !== undefined && value !== '') return value;
    }
    return null;
  }

  // Canonical market snapshot shared by browser Super Panel and autonomous Cloud.
  function normalizeCoinContext(coin = {}, btcCoin = {}) {
    const hasNullExp = Boolean(coin.__hasNullExp) ||
      ((coin['exp:5m'] === null || coin['exp:5m'] === undefined) &&
       (coin['exp:1m'] === null || coin['exp:1m'] === undefined));
    const oi5Value = firstDefinedE123(coin, ['oi_trend:5m', 'oi_trend']);
    const oi5Raw = oi5Value === null ? null : n(oi5Value, null);
    const oi4hValue = firstDefinedE123(coin, ['oi_trend:4h']);
    const oi4hRaw = oi4hValue === null ? null : n(oi4hValue, null);
    const oiTr4h = oi4hRaw === null ? 0 : oi4hRaw;
    const oiEff = getEffectiveOiTrend(coin);

    const lsrValue = firstDefinedE123(coin, ['lsr:5m', 'lsr']);
    const lsrRaw = lsrValue === null ? null : n(lsrValue, null);
    const lsr5 = lsrRaw === null ? 1.35 : lsrRaw;
    const lsrTr5 = n(firstDefinedE123(coin, ['lsr_trend:5m', 'lsr_trend']), 0);
    const lsrTr4h = n(firstDefinedE123(coin, ['lsr_trend:4h']), 0);

    const exp1 = n(firstDefinedE123(coin, ['exp:1m']), 0);
    const exp5 = n(firstDefinedE123(coin, ['exp:5m', 'exp']), exp1);
    const exp15 = n(firstDefinedE123(coin, ['exp:15m']), exp5);
    const exp1h = n(firstDefinedE123(coin, ['exp:1h']), exp15);
    const eb1 = n(firstDefinedE123(coin, ['exp_btc:1m']), 0);
    const eb5Value = firstDefinedE123(coin, ['exp_btc:5m']);
    let eb5 = eb5Value === null ? null : n(eb5Value, 0);
    if (!hasNullExp && (eb5 === null || eb5 === 0)) {
      const btcE5 = n(firstDefinedE123(btcCoin, ['exp:5m']), 0);
      eb5 = (exp5 !== 0 || btcE5 !== 0) ? Number((exp5 - btcE5).toFixed(2)) : 0;
    }
    eb5 = eb5 === null ? 0 : eb5;
    const eb15 = n(firstDefinedE123(coin, ['exp_btc:15m']), eb5);
    const eb1h = n(firstDefinedE123(coin, ['exp_btc:1h']), eb15);
    const eb4h = n(firstDefinedE123(coin, ['exp_btc:4h']), eb1h);
    const eb1d = n(firstDefinedE123(coin, ['exp_btc:1D', 'exp_btc:1d']), 0);

    const rsi1 = Math.round(n(firstDefinedE123(coin, ['rsi:1m']), 50));
    const rsi5Value = firstDefinedE123(coin, ['rsi:5m']);
    const rsi5 = rsi5Value !== null
      ? Math.round(n(rsi5Value, 50))
      : (hasNullExp ? Math.round(rsi1 * 0.88) : rsi1);
    const rsi15 = Math.round(n(firstDefinedE123(coin, ['rsi:15m']), rsi5));
    const chg1d = n(firstDefinedE123(coin, ['price_change:1D', 'price_change_24h']), 0);
    const trades1D = n(firstDefinedE123(coin, ['trades:1D']), 0);
    const fundingValue = firstDefinedE123(coin, ['funding_rate', 'fundingRate']);
    const fundingRate = fundingValue === null ? null : n(fundingValue, null);
    const session = coin.__session && typeof coin.__session === 'object' ? coin.__session : {};

    return {
      hasNullExp, oi5Raw, oi4hRaw, oiEff, oiTr4h,
      lsrRaw, lsr5, lsrTr5, lsrTr4h,
      eb1, eb5, eb15, eb1h, eb4h, eb1d,
      exp1, exp5, exp15, exp1h,
      rsi1, rsi5, rsi15, chg1d, trades1D, fundingRate,
      accum: extractMtfAccumulation(coin),
      hft: extractHftMetrics(coin),
      session
    };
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
      ? (lsr >= 1.85 || lsrTr5 > 0.5)
      : (lsr <= 1.15 || lsrTr5 < -0.5);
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

  function assignSubBot(input = {}) {
    const side = String(input.side || 'LONG').toUpperCase();
    if (side === 'SHORT') return input.trapType === 'LONG_TRAP' ? 'G8' : 'G4';
    if (input.forceG5 || (input.btcReset && n(input.eb5) > 1.5 && n(input.eb1h) >= 0)) return 'G5';
    if (input.bucket === 'E3_NEW_OPPORTUNITY' || input.flipped) return 'G8';
    if (input.hasHtfAccum && n(input.eb1h) > 1.2 && n(input.eb5) > 1.5) return 'G7';
    if (n(input.maxRng) >= 4 && n(input.rsi5, 50) <= 60) return 'G6';
    if (input.bucket === 'E2_PULLBACK' && input.inC2OrC3) return 'G4';
    if (input.bucket === 'E2_PULLBACK') return 'G2';
    return 'G1';
  }

  function directionalChartSignals(features, side) {
    const f = features || {};
    return side === 'SHORT'
      ? { release: Boolean(f.rangeReleaseDown || f.boxBreakoutDown),
          reload: Boolean(f.wyckoffRedistributionLps),
          reclaim: Boolean(f.wyckoffSpringBear || f.boxSweepReclaimDown) }
      : { release: Boolean(f.rangeReleaseUp || f.boxBreakoutUp),
          reload: Boolean(f.wyckoffReaccumSweepLps),
          reclaim: Boolean(f.wyckoffSpringBull || f.boxSweepReclaimUp) };
  }

  function confirmedReload({ side, bar, ema21, price, nearDynamicEmas, structuralReload } = {}) {
    if (!bar || nearDynamicEmas !== true || ![bar.open, bar.close, ema21, price].every(v => Number.isFinite(v) && v > 0)) return false;
    if (side === 'SHORT') {
      return bar.close < bar.open && bar.close <= ema21 && price <= ema21 &&
        (structuralReload === true || (Number.isFinite(bar.high) && bar.high >= ema21));
    }
    return bar.close > bar.open && bar.close >= ema21 && price >= ema21 &&
      (structuralReload === true || (Number.isFinite(bar.low) && bar.low <= ema21));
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
    const triadPowerConfirmed = input.requirePaperTrigger && input.nativeInputs ?
      bucketState==='TRIGGERED' && paperTrident(input.nativeInputs,input.paperTrigger?.tf,side) : Boolean(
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
      { key: STRATEGY_KEYS.E3, bucket: 'E3', score: scoreE3, triggered: !shielded && triadPowerConfirmed && input.hadFirstShot === true && accum.hasHtfAccum === true && springOr2ndWave }
    ];
    const classified = bucket === 'E1_WAVE_START' ? STRATEGY_KEYS.E1
      : bucket === 'E2_PULLBACK' ? STRATEGY_KEYS.E2
      : bucket === 'E3_NEW_OPPORTUNITY' ? STRATEGY_KEYS.E3 : '';
    if (input.requirePaperTrigger === true) {
      const proof=input.paperTrigger;
      for(const candidate of candidates){
        if(candidate.key!==classified||proof?.status!=='PASS'||proof.setup!==candidate.bucket) {
          candidate.triggered=false;
          continue;
        }
        // The structural receipt replaces only the legacy trigger evidence.
        // Context and every downstream execution/risk gate still apply.
        // A10 owns the measured taker decision. Never demand another print
        // at 1.04 before that context has even been evaluated.
        candidate.triggered=!shielded&&triadPowerConfirmed&&
          (candidate.bucket!=='E3'||accum.hasHtfAccum===true);
      }
    }
    const preferred = String(input.preferredEngineKey || '');
    candidates.sort((a, b) => {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      if (a.triggered && (a.key === classified || b.key === classified)) return a.key === classified ? -1 : 1;
      if (a.key === preferred && b.score - a.score <= 6) return -1;
      if (b.key === preferred && a.score - b.score <= 6) return 1;
      return b.score - a.score;
    });
    const winner = input.requirePaperTrigger===true ? candidates.find(row=>row.key===classified)||candidates[0] : candidates[0];
    return {
      triadPowerConfirmed, candidates, winner,
      scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      readyToEnter: Boolean(bucketState === 'TRIGGERED' && winner.triggered && !shielded)
    };
  }

  // Paper-only context: a fresh closed trendline break can corroborate near-balanced
  // taker flow. Never use an open candle, an old break, or an invented volume ratio.
  function freshClosedBreak(candles, tf, compute) {
    if (!Array.isArray(candles) || candles.length < 24 || typeof compute !== 'function') return { long: false, short: false };
    try {
      const now = compute(candles, tf, { strictBacktest: true });
      const old = compute(candles.slice(0, -2), tf, { strictBacktest: true });
      if (!now || !old) return { long: false, short: false };
      return {
        long: Boolean((now.brokenLtb || now.ltb?.broken) && !(old.brokenLtb || old.ltb?.broken) && old.ltb),
        short: Boolean((now.brokenLta || now.lta?.broken) && !(old.brokenLta || old.lta?.broken) && old.lta)
      };
    } catch (_) { return { long: false, short: false }; }
  }

  const PAPER_STEPS = Object.freeze({'1m':60,'5m':300,'15m':900});
  const PAPER_BUCKETS = Object.freeze({E1_WAVE_START:'E1',E2_PULLBACK:'E2',E3_NEW_OPPORTUNITY:'E3'});
  const PAPER_MARKET = 'BINANCE_USDM';

  function priceKey(value) { return Number(value).toPrecision(12); }
  function entryIdentity(p) {
    const identity = [p.source,p.symbol,p.side,p.tf,p.setup,p.anchorStartSec,p.anchorEndSec,
      priceKey(p.boxLow),priceKey(p.boxHigh),p.legStartSec||0,p.legEndSec||0].join(':');
    return p.version === 2 ? [identity,p.triggerKind,p.breakoutCloseSec,p.defenseSec || 0,
      priceKey(p.referenceAtr),p.rangeLevel ?? 'NA'].join(':') : identity;
  }

  // The same fixed history, direction and candle clock produce the same
  // geometry independently of the browser's fetch limit or the Cloud's ATR warmup.
  function buildPaperTriggerEvidence({candles, symbol, tf, side, asOfSec, triggerOpenSec} = {}) {
    const step=PAPER_STEPS[tf], sym=String(symbol||'').toUpperCase();
    const meta={version:1,symbol:sym,tf:tf||null,side:side||null,source:PAPER_MARKET};
    const wait=(status,reason)=>({...meta,status,reason,provenSetup:null});
    if(!step || !/^[A-Z0-9]{1,24}USDT$/.test(sym) || !['LONG','SHORT'].includes(side) ||
       !Number.isFinite(asOfSec) || (!Array.isArray(candles)||!candles.length)) return wait('INSUFFICIENT_DATA','SEM_JANELA_DE_ENTRADA');
    const end=Math.floor(asOfSec/step)*step;
    if(!Number.isSafeInteger(triggerOpenSec)||triggerOpenSec!==end-step) {
      return wait('INSUFFICIENT_DATA','VELA_DO_GATILHO_FORA_DO_CICLO');
    }
    const rows=candles.filter(r=>Number.isSafeInteger(r?.time)&&r.time+step<=asOfSec).slice(-25);
    const valid=(b,i)=>b.time===end-(25-i)*step && b.marketSource===PAPER_MARKET &&
       b.marketSymbol===sym && b.marketTf===tf && [b.open,b.close,b.low,b.high].every(Number.isFinite) &&
       b.low>0 && b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close);
    if(rows.length!==25||!rows.every(valid))return wait('INSUFFICIENT_DATA','VELAS_PERP_FECHADAS_INCOMPLETAS');

    const sign=side==='LONG'?1:-1;
    const axis=rows.map(b=>({time:b.time,o:sign*b.open,c:sign*b.close,
      lo:sign*(sign>0?b.low:b.high),hi:sign*(sign>0?b.high:b.low)}));
    const hi=a=>Math.max(...a.map(b=>b.hi)), lo=a=>Math.min(...a.map(b=>b.lo));
    const atr=axis.slice(10,24).reduce((sum,b,i)=>{
      const prev=axis[9+i].c;
      return sum+Math.max(b.hi,prev)-Math.min(b.lo,prev);
    },0)/14;
    if(!Number.isFinite(atr)||atr<=0)return wait('INSUFFICIENT_DATA','ATR_FECHADO_INDISPONIVEL');
    const trigger=axis[24], box=axis.slice(12,24), before=axis.slice(0,12);
    const boxHigh=hi(box),boxLow=lo(box),span=boxHigh-boxLow;
    const fullSpan=hi(axis.slice(0,24))-lo(axis.slice(0,24));
    const ratio=fullSpan>0?span/fullSpan:1;
    const rangeLevel=ratio<=0.28?5:ratio<=0.38?4:ratio<=0.50?3:2;
    const directional=trigger.c>trigger.o;
    const breaks=directional&&trigger.c>boxHigh;
    const tolerance=0.15*atr;
    const extensionsOk=(level)=>trigger.c-level<=atr;
    const impulseCandidates=[];
    for(let i=0;i+3<before.length;i++){
      const legs=before.slice(i,i+4);
      if(legs[3].c-legs[0].c>=4.5*atr &&
         legs.slice(1).every((b,j)=>b.c>=legs[j].c) &&
         before.slice(i+4).every(b=>b.c>=legs[3].c-0.5*atr)) impulseCandidates.push(legs);
    }
    const impulse=impulseCandidates.findLast(legs=>boxLow>=legs[3].c-0.5*atr)||null;
    const retainedImpulse=impulseCandidates.length>0;
    const boxCompressed=span>0&&rangeLevel>=3;

    const oldBox=axis.slice(9,21), reload=hi(oldBox), between=axis.slice(21,24);
    const breakoutIdx=between.findIndex((b,i)=>b.c>reload && (i===0||between[i-1].c<=reload));
    const protectedAfterBreak=breakoutIdx>=0&&between.slice(breakoutIdx+1).every(b=>b.c>reload&&b.lo>=reload-tolerance);
    const touched=trigger.lo>=reload-tolerance&&trigger.lo<=reload+tolerance&&trigger.lo<between.at(-1).c;
    const E2=protectedAfterBreak&&touched&&directional&&trigger.c>reload&&extensionsOk(reload);
    const E3=breaks&&boxCompressed&&Boolean(impulse)&&extensionsOk(boxHigh);
    const E1=breaks&&span>0&&span<=3.1*atr&&(boxCompressed||span<=2*atr)&&!retainedImpulse&&extensionsOk(boxHigh);
    // Keep an existing receipt stable. For a pending setup use the last
    // takeover of a fully known ceiling. No high/low from the live bar.
    let setup=E3?'E3':E2?'E2':E1?'E1':null;
    let kind, defended, leg;
    if (!setup && directional) {
      // Same 12-bar level as the original breakout. A retest can settle
      // on one bar and reclaim on the next, still below the impulse high.
      for (let i=23; i>=16; i--) {
        const prior=axis.slice(i-12,i), level=hi(prior), b=axis[i];
        if (b.c<=level || b.c<=b.o) continue;
        const held=axis.slice(i+1,24);
        const test=trigger.lo<=level+tolerance ? trigger : held.at(-1);
        if (test && test.lo<=level+tolerance && test.lo>=level-tolerance &&
            test.lo<b.c && held.every(v=>v.c>=level && v.lo>=level-tolerance) &&
            trigger.lo>=level-tolerance && trigger.c>level && extensionsOk(level) &&
            (test===trigger || trigger.c>test.hi)) {
          setup='E2'; kind='DEFENDED_RETEST';
          defended={prior,level,test,breakout:b};
        }
        break;
      }

      // A first directional leg must take a pre-existing swing and leave
      // a higher floor. A long wick, a rising price or a Range reset alone
      // cannot prove it. The trigger takes the reaction high, not the peak.
      if (!setup && trigger.c>axis[23].hi) {
        for (let i=20; i>=12; i--) {
          const prior=axis.slice(i-12,i), level=hi(prior), b=axis[i];
          if (b.c<=level || b.c<=b.o) continue;
          const origin=prior.slice(-4).reduce((a,v)=>v.lo<a.lo?v:a);
          const rest=axis.slice(i+1,24);
          const peak=hi([b,...rest.slice(0,-1)]);
          const support=lo(rest);
          const test=rest.findLast(v=>v.lo===support);
          const defendedLevel=support<=level+tolerance && support>=level-tolerance;
          const tight=hi(rest)-support<=2*atr && hi(rest)-support<=0.5*(peak-origin.lo);
          if (b.c-origin.lo>=atr && peak-level>=atr && support>=level-tolerance &&
              rest.every(v=>v.c>=level) && rest.at(-1).c<peak && rest.some(v=>v.c<v.o) &&
              (defendedLevel || tight) && trigger.lo>=support-tolerance &&
              trigger.c>level && trigger.c-support<=atr && trigger.c<=peak+atr) {
            setup='E3'; kind='SECOND_LEG_RECLAIM';
            defended={prior,level:support,test,breakout:b};
            leg={start:origin.time,end:b.time+step};
          }
          break;
        }
      }

      // A measured expansion out of the same bounded base also counts when
      // the preceding 12 bars are too similar for a compression ratio.
      if (!setup && breaks && !retainedImpulse && span>0 && span<=3.1*atr &&
          trigger.c-trigger.o>=atr && trigger.o<=boxHigh && extensionsOk(boxHigh)) {
        setup='E1'; kind='BASE_EXPANSION';
      }
    }
    if(!setup) {
      const result=wait('WAIT','E1_SEM_SAIDA_FECHADA_E2_SEM_RETESTE_E3_SEM_NOVA_CAIXA');
      return {...result,triggerOpenSec:trigger.time,triggerCloseSec:end,rangeLevel};
    }

    const anchor=defended?.prior ?? (setup==='E2'?oldBox:box);
    const edge=defended?.level ?? (setup==='E2'?reload:boxHigh);
    const contract={...meta,status:'PASS',setup,provenSetup:setup,
      ...(kind ? {version:2,defenseSec:defended?.test.time ?? null} : {}),
      anchorStartSec:anchor[0].time,anchorEndSec:anchor.at(-1).time+step,
      legStartSec:leg?.start ?? (setup==='E3'?impulse[0].time:null),legEndSec:leg?.end ?? (setup==='E3'?impulse[3].time+step:null),
      breakoutCloseSec:defended?defended.breakout.time+step:setup==='E2'?between[breakoutIdx].time+step:end,
      triggerOpenSec:trigger.time,triggerCloseSec:end,entryAnchor:sign*edge,
      invalidation:sign*Math.min(trigger.lo,edge,defended?.test.lo ?? edge),referenceAtr:atr,
      triggerKind:kind || (setup==='E2'?'DEFENDED_RETEST':setup==='E3'?'SECOND_BOX_BREAK':'ROOT_BOX_BREAK'),
      boxLow:sign>0?lo(anchor):-hi(anchor),boxHigh:sign>0?hi(anchor):-lo(anchor),
      rangeLevel:setup==='E2'?null:rangeLevel};
    contract.boxId=entryIdentity(contract);
    contract.eventId=[contract.boxId,end,priceKey(contract.entryAnchor),priceKey(contract.invalidation)].join(':');
    return contract;
  }

  function resolvePaperTriggerBucket({bucket,bucketState,evidence,accum,hasNullExp}={}) {
    // The local/Cloud shortlist is eligibility, not the mold. A confirmed
    // candle may refine an already TRIGGERED candidate exactly once.
    if (!PAPER_BUCKETS[bucket] || bucketState!=='TRIGGERED' || evidence?.status!=='PASS') return bucket;
    if(evidence.setup==='E3' && accum?.hasHtfAccum===true) return 'E3_NEW_OPPORTUNITY';
    if(evidence.setup==='E2') return 'E2_PULLBACK';
    if(evidence.setup==='E1' && (Number(accum?.maxRng)>=3 || hasNullExp===true)) return 'E1_WAVE_START';
    return bucket;
  }

  function lockPaperTrigger(evidence, bucket) {
    const expected=PAPER_BUCKETS[bucket]||null;
    if(!expected)return {...evidence,status:'WAIT',reason:'SEM_MOLDE_NA_GAVETA',setup:null};
    if(evidence?.status!=='PASS')return {...evidence,setup:expected};
    if(evidence.setup!==expected) return {...evidence,status:'WAIT',reason:'MOLDE_DIVERGE_DA_CAIXA',setup:expected};
    return {...evidence,reason:null};
  }

  function validatePaperTrigger(proof,{symbol,side,tf,setup,entry,stop,asOfSec}={}) {
    const reject=reason=>({ok:false,reason});
    const step=PAPER_STEPS[tf], sign=side==='LONG'?1:side==='SHORT'?-1:0;
    if(!step||!sign||!proof||proof.status!=='PASS'||![1,2].includes(proof.version))return reject('GATILHO_ESTRUTURAL_NAO_CONFIRMADO');
    const reclaim=setup==='E3' && proof.version===2 && proof.triggerKind==='SECOND_LEG_RECLAIM';
    const boundary=sign>0?proof.boxHigh:proof.boxLow;
    if(proof.source!==PAPER_MARKET||symbol!==proof.symbol||side!==proof.side||tf!==proof.tf||
       setup!==proof.setup||setup!==proof.provenSetup||!['E1','E2','E3'].includes(setup)||
       ![proof.anchorStartSec,proof.anchorEndSec,proof.triggerOpenSec,proof.triggerCloseSec].every(Number.isSafeInteger)||
       ![proof.boxLow,proof.boxHigh,proof.entryAnchor,proof.invalidation,proof.referenceAtr].every(x=>Number.isFinite(x)&&x>0)||
       proof.boxHigh<=proof.boxLow||proof.anchorEndSec-proof.anchorStartSec!==12*step||proof.anchorEndSec>proof.triggerOpenSec||
       (!reclaim && proof.entryAnchor!==boundary)||sign*(proof.entryAnchor-proof.invalidation)<0||
       (setup==='E1'&&(proof.triggerKind!==(proof.version===2?'BASE_EXPANSION':'ROOT_BOX_BREAK')||proof.breakoutCloseSec!==proof.triggerCloseSec))||
       (setup==='E2'&&(proof.triggerKind!=='DEFENDED_RETEST'||!Number.isSafeInteger(proof.breakoutCloseSec)||
         proof.breakoutCloseSec<=proof.anchorEndSec||proof.breakoutCloseSec>proof.triggerOpenSec))||
       (proof.version===2 && setup!=='E1' && (
         !Number.isSafeInteger(proof.defenseSec)||proof.defenseSec%step!==0||
         proof.breakoutCloseSec!==proof.anchorEndSec+step||proof.defenseSec<proof.breakoutCloseSec||
         proof.defenseSec>proof.triggerOpenSec||proof.triggerOpenSec-proof.anchorEndSec>12*step))||
       (reclaim && (!Number.isSafeInteger(proof.legStartSec)||proof.legStartSec%step!==0||proof.legStartSec<proof.anchorEndSec-4*step||
         proof.legStartSec>=proof.anchorEndSec||proof.legEndSec!==proof.breakoutCloseSec||
         proof.defenseSec>=proof.triggerOpenSec||proof.triggerOpenSec-proof.legEndSec<3*step||
         sign*(proof.entryAnchor-boundary)<-0.15*proof.referenceAtr))||
       (setup==='E3'&&!reclaim&&(proof.version!==1||proof.triggerKind!=='SECOND_BOX_BREAK'||!Number.isSafeInteger(proof.legStartSec)||
         !Number.isSafeInteger(proof.legEndSec)||proof.legEndSec-proof.legStartSec!==4*step||
         proof.legEndSec>proof.anchorStartSec||![3,4,5].includes(proof.rangeLevel)||proof.breakoutCloseSec!==proof.triggerCloseSec))||
       proof.triggerCloseSec!==proof.triggerOpenSec+step||proof.boxId!==entryIdentity(proof)||
       proof.eventId!==[proof.boxId,proof.triggerCloseSec,priceKey(proof.entryAnchor),priceKey(proof.invalidation)].join(':')) {
      return reject('IDENTIDADE_DA_CAIXA_DIVERGENTE');
    }
    if(!Number.isFinite(asOfSec)||proof.triggerCloseSec!==Math.floor(asOfSec/step)*step) return reject('GATILHO_ESTRUTURAL_EXPIRADO');
    if(!Number.isFinite(entry)||entry<=0||sign*(entry-proof.entryAnchor)<=0||
       sign*(entry-proof.entryAnchor)>proof.referenceAtr) return reject('PRECO_FORA_DA_CAIXA_EXECUTAVEL');
    if(stop!==undefined&&(!Number.isFinite(stop)||stop<=0||sign*(stop-proof.invalidation)>0)) return reject('STOP_DENTRO_DA_INVALIDACAO_DA_CAIXA');
    return {ok:true,key:['PAPER_SETUP',symbol,side,tf,proof.triggerCloseSec].join(':')};
  }

  function paperTriggerForRisk(proof) {
    if(proof?.status!=='PASS')return null;
    return {status:'OBSERVED',side:proof.side,tf:proof.tf,triggerCloseSec:proof.triggerCloseSec,
      [proof.setup]:true,[proof.setup+'Invalidation']:proof.invalidation};
  }

  function samePaperTrigger(left,right) {
    return left?.status==='PASS'&&right?.status==='PASS'&&typeof left.eventId==='string'&&
      left.eventId===right.eventId&&left.symbol===right.symbol&&left.tf===right.tf&&left.side===right.side&&left.setup===right.setup;
  }

  // Counterfactual only. Never reads open candles or supplies an execution gate.
  function observePaperStructure({ candles, tf, side, asOfSec, atr, entry } = {}) {
    const step = {'1m':60,'5m':300,'15m':900}[tf];
    const fail = (reason) => ({ mode:'SHADOW_ONLY', status:'INSUFFICIENT_DATA', reason, tf:tf||null, side:side||null });
    if (!step || !Array.isArray(candles) || !['LONG','SHORT'].includes(side) ||
        !Number.isFinite(asOfSec) || !(atr>0) || !(entry>0)) return fail('SEM_JANELA_DE_ENTRADA');
    const end = Math.floor(asOfSec/step)*step;
    const rows = candles.filter(c=>Number.isSafeInteger(c?.time)&&c.time+step<=asOfSec).slice(-25);
    const valid = (b,i) => b.time===end-(25-i)*step && b.marketSource==='BINANCE_USDM' &&
      [b.open,b.close,b.low,b.high].every(Number.isFinite) && b.low>0 &&
      b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close);
    if (rows.length!==25 || !rows.every(valid)) return fail('VELAS_PERP_FECHADAS_INCOMPLETAS');
    const sign=side==='LONG'?1:-1, high=bars=>Math.max(...bars.map(b=>b.high)), low=bars=>Math.min(...bars.map(b=>b.low));
    const trigger=rows.at(-1), box=rows.slice(-13,-1), outside=rows.slice(0,12);
    const boxHigh=high(box), boxLow=low(box);
    const rangeRatio=(boxHigh-boxLow)/Math.max(1e-12, high(rows.slice(0,-1))-low(rows.slice(0,-1)));
    const boxRange=rangeRatio<=0.28?5:rangeRatio<=0.38?4:rangeRatio<=0.5?3:2;
    const edge=sign>0?boxHigh:boxLow, oppositeEdge=sign>0?boxLow:boxHigh;
    const breaks=sign*(trigger.close-edge)>0 && sign*(box.at(-1).close-edge)<=0;
    const validDirectionalClose=sign*(trigger.close-trigger.open)>0;
    const swept=sign>0 ? (trigger.low<boxLow*0.9995&&trigger.close>boxLow)
      : (trigger.high>boxHigh*1.0005&&trigger.close<boxHigh);
    const withinDistance=(level,limit) => sign*(entry-level)>=0 && sign*(entry-level)<=limit*atr;
    const previous=rows.slice(-16,-4);
    const reloadLevel=sign>0?high(previous):low(previous);
    const crossed=rows.slice(-4,-1).some(b=>sign*(b.close-reloadLevel)>0);
    const touched=sign*(sign>0?trigger.low-reloadLevel:trigger.high-reloadLevel)<=0.15*atr;
    const reload=crossed && touched && validDirectionalClose && sign*(trigger.close-reloadLevel)>0 && withinDistance(reloadLevel,1);
    const priorImpulse=outside.some((b,i)=>i>=3&&sign*(b.close-outside[i-3].close)>=4.5*atr);
    const protectedRetest=sign>0 ? boxLow>low(outside) : boxHigh<high(outside);
    return {
      mode:'SHADOW_ONLY',status:'OBSERVED', tf, side,
      boxId:[tf,side,box[0].time,box.at(-1).time,boxLow,boxHigh].join(':'), triggerCloseSec:trigger.time+step,
      boxHigh,boxLow,rangeLevel:boxRange,rangeRatio:Number(rangeRatio.toFixed(3)),reloadLevel,
      sweep:swept,breakout:breaks,priorImpulse,protectedRetest,
      E2Invalidation:sign>0?Math.min(trigger.low,reloadLevel):Math.max(trigger.high,reloadLevel),
      E3Invalidation:sign>0?Math.min(trigger.low,edge):Math.max(trigger.high,edge),
      E1:boxRange>=3&&validDirectionalClose&&((breaks&&withinDistance(edge,1))||(swept&&withinDistance(oppositeEdge,2.45))),
      E2:reload,
      E3:boxRange>=3&&priorImpulse&&protectedRetest&&validDirectionalClose&&breaks&&withinDistance(edge,1)
    };
  }

  function observePaperCorridor({liq, side, entry, stop, nowMs, costPct=0.15} = {}) {
    const sign=side==='LONG'?1:side==='SHORT'?-1:0;
    const age=Number(nowMs)-Number(liq?.ts);
    const absent = (reason)=>({status:'UNKNOWN',reason});
    if (!sign || !(entry>0) || !(stop>0) || sign*(entry-stop)<=0) return absent('PLANO_SEM_STOP_VALIDO');
    if (!liq?.ok || !(age>=0 && age<=75000)) return absent('BOOK_INDISPONIVEL_OU_ANTIGO');
    if (!(Number(liq.refPrice)>0)) return absent('BOOK_SEM_REFERENCIA');
    const walls=sign>0?liq.topAskWalls:liq.topBidWalls;
    const ahead=(Array.isArray(walls)?walls:[]).filter(w=>w?.isFirm===true && w.isSpoofSuspect!==true &&
      Number.isFinite(Number(w.price)) && sign*(Number(w.price)-entry)>0);
    const next=ahead.sort((a,b)=>sign*(a.price-b.price))[0];
    if (!next) return absent('SEM_PAREDE_FIRME_ADIANTE');
    const wallPrice=Number(next.price), roomPct=100*sign*(wallPrice-entry)/entry;
    const riskPct=100*Math.abs(entry-stop)/entry;
    const sources=Array.isArray(next.exchanges)?next.exchanges: [];
    return { status:'OBSERVED', wallPrice, bookAt:Number(liq.ts), sources,
      sameContract:sources.length===1&&sources[0]==='BINANCE_PERP',
      roomPct:Number(roomPct.toFixed(3)), roomRR:Number((Math.max(0,roomPct-costPct)/(riskPct+costPct)).toFixed(2)) };
  }

  // Only replaces the standalone EMA veto for an already eligible E2/E3.
  // No proof means the original EMA guard still applies.
  function canUseStructureInsteadOfEma({ strategy, side, tf, structure, corridor, entry, stop, rrToTarget,
    minimum, baseDistAtr, routeApproved, flowApproved, nowMs, routeTriggerOpenSec } = {}) {
    const sign=side==='LONG'?1:side==='SHORT'?-1:0, step={'1m':60,'5m':300,'15m':900}[tf];
    if (!sign || !step || !(entry>0) || !(stop>0) || sign*(entry-stop)<=0 ||
        !Number.isFinite(minimum) || minimum<=0 || routeApproved!==true || flowApproved!==true ||
        !Number.isFinite(baseDistAtr) || baseDistAtr>3.1 || baseDistAtr<0 ||
        !['E2','E3'].includes(strategy) || structure?.status!=='OBSERVED' ||
        structure.side!==side || structure.tf!==tf || structure[strategy]!==true ||
        !Number.isFinite(routeTriggerOpenSec) || routeTriggerOpenSec+step!==structure.triggerCloseSec ||
        corridor?.status!=='OBSERVED' || corridor.sameContract!==true) return false;
    const candleAge=nowMs/1000-structure.triggerCloseSec, bookAge=nowMs-corridor.bookAt;
    const invalidation=structure[strategy+'Invalidation'];
    if (!(candleAge>=0&&candleAge<step&&bookAge>=0&&bookAge<=75000) ||
        !(Number.isFinite(invalidation)&&invalidation>0&&sign*(invalidation-stop)>=0) ||
        !Number.isFinite(rrToTarget) || rrToTarget<minimum) return false;
    // Recalculate with the actual entry/stop; a stale geometry must not open a route.
    const roomPct=100*sign*(Number(corridor.wallPrice)-entry)/entry;
    const riskPct=100*Math.abs(entry-stop)/entry;
    const wallRR=(roomPct-0.15)/(riskPct+0.15);
    return wallRR>=minimum;
  }

  function isConfirmedRoot({ approved, bucket, strategy, rootFivePillarsApproved } = {}) {
    return approved === true && bucket === 'E1_WAVE_START' && strategy === 'E1' && rootFivePillarsApproved === true;
  }

  // Only the selected candidate consumes this snapshot. Read native fields
  // before display/shortlist aliases fill blanks or borrow another period.
  function readPaperInputs(row, asOfMs) {
    const read = key => {
      const value=row?.[key];
      if (typeof value!=='number' && (typeof value!=='string'||!value.trim())) return null;
      return Number.isFinite(Number(value)) ? Number(value) : null;
    };
    const ranges=readEassetsRangeLevels(row);
    const frames={};
    for (const tf of Object.keys(PAPER_STEPS)) {
      frames[tf]={ema:read('ema_trend:'+tf),btc:read('exp_btc:'+tf),range:ranges[tf]??null};
    }
    return {
      asOfMs:Number.isSafeInteger(asOfMs) ? asOfMs : null, frames,
      // The published feed has OI Trend 5m and 4h. The trident uses 5m
      // explicitly for both entry clocks. Never synthesize it from 4h.
      oiTf:'5m', oi:read('oi_trend:5m'), tradesTf:'1m', trades:read('trades_minute:1m'),
      hft:extractHftMetrics(row||{})
    };
  }

  // Preserve the last actual observation before the close. A single low
  // Range value cannot be interpreted as a release. No cross-frame carry.
  const rangeHistory=new Map();
  function observePaperRange(symbol,side,tf,inputs,nowMs) {
    const width=PAPER_STEPS[tf]*1000, ts=inputs?.asOfMs;
    const range=inputs?.frames?.[tf]?.range;
    if (!width || !Number.isSafeInteger(ts) || !Number.isSafeInteger(range) ||
        ts>nowMs || nowMs-ts>120000) return null;
    const key=[symbol,side,tf].join(':'), start=Math.floor(ts/width)*width;
    const last=rangeHistory.get(key);
    if (last && ts<last.ts) return null;
    const prior=last?.start===start ? last.prior : last?.start===start-width ? last.range : null;
    rangeHistory.set(key,{ts,start,range,prior});
    if (rangeHistory.size>512) rangeHistory.delete(rangeHistory.keys().next().value);
    return prior;
  }

  function paperTrident(inputs, tf, side) {
    const sign=side==='SHORT'?-1:1;
    const frame=inputs?.frames?.[tf];
    return Number.isFinite(inputs?.oi) && sign*inputs.oi>=0.35 &&
      Number.isFinite(frame?.btc) && sign*frame.btc>0 && Number.isFinite(inputs.trades) &&
      (inputs.trades>=750 || inputs.hft?.tpsRatio>=1.22 || inputs.hft?.maxTl>=1);
  }

  // One measured flow receipt for the panel, worker and final bridge.
  function paperFlowEvidence({proof,bar,inputs,strategy,reloadConfirmed,minimum,
    minOiTrend,macroCause,entry,side,tf}={}) {
    const sign=side==='SHORT'?-1:1;
    const realTaker=measuredTaker(bar) && bar.time===proof?.triggerOpenSec &&
      bar.marketTf===tf && bar.marketSymbol===proof.symbol && proof.side===side;
    const buy=bar?.observedBuyQuote, sell=realTaker ? bar.volume-buy : null;
    const ratio=realTaker ? Number(((sign>0?buy:sell)/Math.max(1e-9,sign>0?sell:buy)).toFixed(2)) : null;
    const span=bar?.high-bar?.low;
    const wick=span>0 ? Number((100*(sign>0?bar.high-Math.max(bar.open,bar.close):
      Math.min(bar.open,bar.close)-bar.low)/span).toFixed(1)) : null;
    const frame=inputs?.frames?.[tf];
    const trendAligned=Number.isFinite(frame?.ema) && sign*frame.ema>=0;
    const atLevel=proof?.status==='PASS' && sign*(entry-proof.entryAnchor)>0 &&
      sign*(entry-proof.entryAnchor)<=proof.referenceAtr;
    const continuation=strategy==='E2'||proof?.triggerKind==='SECOND_LEG_RECLAIM';
    return {
      strategy,reloadConfirmed,ratio,minimum,wick,requireMeasuredTaker:true,realTaker,
      directionalClose:sign*(bar?.close-bar?.open)>0,nearBase:atLevel,
      freshBreak:proof?.status==='PASS'&&!continuation,macroCause,
      // Trend contextualizes below-Desk flow. A lagging EMA in an E1
      // expansion is not a second breakout requirement.
      flowConfirmed:paperTrident(inputs,tf,side) && sign*inputs.oi>=minOiTrend &&
        inputs.hft.tpsRatio>=1.25 && (!continuation||trendAligned),
      // A tick below a bullish close is not loss of the defended level.
      rejected:!atLevel, continuation
    };
  }

  function decidePaperEntry({proof,inputs,bar,flowEvidence,routeApproved,routeReason,
    symbol,side,tf,setup,entry,stop,nowMs,minOiTrend,previousRange=null,previous={}}={}) {
    const frame=inputs?.frames?.[tf];
    const flow=evaluateTakerContext(flowEvidence);
    const structure=validatePaperTrigger(proof,{symbol,side,tf,setup,entry,stop,asOfSec:Math.floor(nowMs/1000)});
    const data={
      emaTrend:frame?.ema??null,relativeBtc:frame?.btc??null,rangeLevel:frame?.range??null,
      oiTrend:inputs?.oi??null,oiTf:inputs?.oiTf??null,trades:inputs?.trades??null,tradesTf:inputs?.tradesTf??null,
      asOfMs:inputs?.asOfMs??null,taker:flow.observed,previousRange,
      rangeRelease:previousRange===5 && frame?.range===1 ? 'UNCONFIRMED' : null
    };
    const changed=[];
    if (proof?.version===2) changed.push(proof.triggerKind);
    if (setup==='E1' && flow.approved && flow.observed<1.04) changed.push('TAKER_1_04');
    if (previous.phase===false) changed.push('FASE_IGNICAO');
    if (previous.median===false) changed.push('MEDIANA_20');
    if (previous.trigger===false) changed.push('SEGUNDO_GATILHO');
    if (previous.rejected===true && !flowEvidence?.rejected && flow.approved &&
        (setup==='E2'||flow.mode!=='STANDARD')) changed.push('TICK_APOS_FECHAMENTO');
    const done=(status,reason)=>({
      version:'paper-entry-2',symbol,side,tf,setup,eventId:proof?.eventId??null,
      triggerCloseSec:proof?.triggerCloseSec??null,triggerKind:proof?.triggerKind??null,
      selected:true,triggered:proof?.status==='PASS',status,reason,changed,data,flow,
      approved:status==='QUALIFIED'
    });
    if (proof?.status==='INSUFFICIENT_DATA') return done('DATA_UNAVAILABLE',proof.reason);
    if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(inputs?.asOfMs) ||
        inputs.asOfMs>nowMs || nowMs-inputs.asOfMs>120000 ||
        inputs.asOfMs<proof?.triggerCloseSec*1000) return done('DATA_UNAVAILABLE','SNAPSHOT_EASSETS_FORA_DA_VELA');
    for (const key of ['emaTrend','relativeBtc','rangeLevel','oiTrend','trades']) {
      if (!Number.isFinite(data[key])) return done('DATA_UNAVAILABLE','EASSETS_AUSENTE_'+key);
    }
    if (inputs.oiTf!=='5m'||inputs.tradesTf!=='1m'||!Number.isFinite(minOiTrend)||
        !Number.isFinite(flowEvidence?.minimum)) return done('DATA_UNAVAILABLE','CONTEXTO_DE_FLUXO_INCOMPLETO');
    if (proof?.status!=='PASS') return done('ANALYSIS_VETO',proof?.reason||routeReason||structure.reason);
    if (!structure.ok) return done('ANALYSIS_VETO',structure.reason);
    if (!measuredTaker(bar) || flowEvidence.realTaker!==true || flowEvidence.strategy!==setup ||
        bar.marketSymbol!==symbol || bar.marketTf!==tf || bar.time!==proof.triggerOpenSec ||
        bar.marketOpenTimeMs!==proof.triggerOpenSec*1000 || bar.marketCloseTimeMs!==proof.triggerCloseSec*1000-1 ||
        !Number.isSafeInteger(bar.marketObservedAtMs) || bar.marketObservedAtMs<=bar.marketCloseTimeMs ||
        bar.marketObservedAtMs>nowMs || !Number.isSafeInteger(bar.observedTrades) ||
        bar.observedTrades<0) return done('DATA_UNAVAILABLE','FLUXO_USD_M_INDISPONIVEL');
    if (!paperTrident(inputs,tf,side) || (side==='SHORT'?-1:1)*inputs.oi<minOiTrend)
      return done('ANALYSIS_VETO','TRIDENTE_OI_BTC_ATIVIDADE');
    if (routeApproved!==true) return done('ANALYSIS_VETO',routeReason||'ROTA_NAO_CONFIRMADA');
    if (!flow.approved) return done('ANALYSIS_VETO','TAKER_'+flow.mode);
    if (data.rangeRelease && flowEvidence.directionalClose && flow.observed>1) data.rangeRelease='CONFIRMED';
    return done('QUALIFIED',proof.triggerKind);
  }

  function measuredTaker(bar) {
    return bar?.marketSource === 'BINANCE_USDM' && Number.isFinite(bar.observedBuyQuote) &&
      Number.isFinite(bar.volume) && bar.volume > 0 && bar.observedBuyQuote >= 0 && bar.observedBuyQuote <= bar.volume;
  }

  function evaluateTakerContext(input = {}) {
    const ratio = input.ratio == null ? NaN : Number(input.ratio);
    const minimum = Number(input.minimum);
    const wick = input.wick == null ? NaN : Number(input.wick);
    if (input.requireMeasuredTaker === true && input.realTaker !== true) {
      return { approved:false, mode:'WAIT_DATA', observed:null, minimum };
    }
    const valid = Number.isFinite(ratio) && ratio >= 0 && Number.isFinite(minimum) && minimum > 0;
    const wickOk = Number.isFinite(wick) && wick >= 0 && wick <= 44;
    if (!valid || !wickOk) return { approved: false, mode: 'VETO', observed: valid ? ratio : null, minimum };
    if (input.strategy === 'E2' || input.continuation===true) {
      if (input.rejected === true) return { approved: false, mode: 'VETO', observed: ratio, minimum };
      if (input.strategy==='E2' && input.reloadConfirmed !== true) return { approved: false, mode: 'WAIT_RELOAD', observed: ratio, minimum };
      if (input.realTaker !== true || input.directionalClose !== true || input.nearBase !== true) {
        return { approved: false, mode: 'VETO', observed: ratio, minimum };
      }
      if (ratio >= minimum) return { approved: true, mode: 'STANDARD', observed: ratio, minimum };
      // Reclaim is a different trigger than a breakout. Don't accept opposing
      // flow, and require independent confirmation for a below-Desk reading.
      const floor = Math.max(1.0, minimum * 0.80);
      const approved = input.macroCause === true && input.flowConfirmed === true && wick <= 30 && ratio >= floor;
      return { approved, mode: approved ? 'RELOAD_CONTEXT' : 'WAIT_FLOW', observed: ratio, minimum, floor };
    }
    if (ratio >= minimum) return { approved: true, mode: 'STANDARD', observed: ratio, minimum };
    const floor = Math.max(0.90, minimum * 0.80);
    const contextual = input.realTaker === true && input.freshBreak === true &&
      input.directionalClose === true && input.macroCause === true &&
      input.flowConfirmed === true && input.nearBase === true &&
      input.rejected !== true && wick <= 30 && ratio + 1e-9 >= floor;
    return { approved: contextual, mode: contextual ? 'BREAKOUT_CONTEXT' : 'WAIT_FLOW', observed: ratio, minimum, floor };
  }

  // Display helpers only; do not use these strings as execution inputs.
  function describePaperTrigger(proof, reason, setup = proof?.setup) {
    const waiting = {
      E1: ['WAIT_E1','Aguardar fechamento fora da caixa inicial'],
      E2: ['WAIT_E2','Aguardar reteste defendido da borda rompida'],
      E3: ['WAIT_E3','Aguardar retomada no nível defendido ou rompimento de nova caixa']
    };
    if (reason === 'SNAPSHOT_EASSETS_FORA_DA_VELA') {
      return {state:'WAIT_EASSETS',label:'Aguardando dados eAssets atualizados após o fechamento desta vela'};
    }
    if (typeof reason === 'string' && reason.startsWith('EASSETS_AUSENTE_')) {
      return {state:'WAIT_EASSETS',label:'O lote eAssets ainda não trouxe todos os dados do setup'};
    }
    if (reason === 'E1_SEM_SAIDA_FECHADA_E2_SEM_RETESTE_E3_SEM_NOVA_CAIXA') {
      const [state,label] = Object.hasOwn(waiting,setup) ? waiting[setup] : ['WAIT_SETUP','Aguardar confirmação do molde'];
      return {state,label};
    }
    if (proof?.status === 'INSUFFICIENT_DATA' && reason === proof.reason) {
      const labels = {
        SEM_JANELA_DE_ENTRADA: 'Sem janela de entrada verificável',
        VELA_DO_GATILHO_FORA_DO_CICLO: 'Aguardar a vela fechada deste ciclo',
        VELAS_PERP_FECHADAS_INCOMPLETAS: 'Velas fechadas do perpétuo incompletas',
        ATR_FECHADO_INDISPONIVEL: 'ATR das velas fechadas indisponível'
      };
      return {state:'WAIT_CANDLES',label:Object.hasOwn(labels,reason) ? labels[reason] : 'Dados de velas insuficientes'};
    }
    if (reason === 'MOLDE_DIVERGE_DA_CAIXA') return {state:'WAIT_SETUP',label:'A caixa fechada não confirmou o molde selecionado'};
    return null;
  }

  function describePaperCorridor(corridor) {
    if (corridor?.status === 'OBSERVED' && corridor.sameContract === true && Number.isFinite(corridor.roomRR)) {
      return corridor.roomRR === 0 ? '0R líquido até a parede (após custos)'
        : corridor.roomRR + 'R líquido até a parede';
    }
    if (corridor?.status === 'OBSERVED') return 'não confirmado no contrato Binance Perp';
    const detail = {
      PLANO_SEM_STOP_VALIDO:'sem plano de stop válido',
      BOOK_INDISPONIVEL_OU_ANTIGO:'livro indisponível ou antigo',
      BOOK_SEM_REFERENCIA:'livro sem preço de referência',
      SEM_PAREDE_FIRME_ADIANTE:'sem parede firme observada'
    };
    return 'não medido' + (Object.hasOwn(detail,corridor?.reason) ? ' (' + detail[corridor.reason] + ')' : '');
  }

  function describePaperTriggerPair(local, cloud) {
    if (!cloud) return 'Cloud não publicou prova de caixa neste ciclo';
    if (cloud.status === 'INSUFFICIENT_DATA') return 'Estrutura Cloud: ' + describePaperTrigger(cloud,cloud.reason).label;
    if (local?.status !== 'PASS') return 'Sem gatilho estrutural local confirmado para comparar';
    if (cloud.status !== 'PASS') return 'Sem gatilho estrutural Cloud confirmado para comparar';
    return 'Sem par da mesma vela/caixa/molde neste ciclo';
  }

  function monitoringState(reason, pullingBack = false) {
    const text = String(reason || '').toLowerCase();
    if (/stop_estrutural_esticado|esticada|distância ema29/.test(text)) {
      return pullingBack ? 'PULLBACK_FORMING' : 'WAIT_PULLBACK';
    }
    if (/wait_reload|gatilho_compartilhado_e2|sem_reteste/.test(text)) return 'PULLBACK_FORMING';
    if (/wait_data/.test(text)) return 'WAIT_DATA';
    if (/taker|fluxo/.test(text)) return 'WAIT_FLOW';
    return null;
  }

  return { observePaperRange, readPaperInputs, paperTrident, paperFlowEvidence, decidePaperEntry, readEassetsRangeLevels, describeEassetsRange, describeUsdMTrigger, describePaperTrigger, describePaperCorridor, describePaperTriggerPair, directionalChartSignals, confirmedReload, freshClosedBreak, buildPaperTriggerEvidence, resolvePaperTriggerBucket, lockPaperTrigger, validatePaperTrigger, paperTriggerForRisk, samePaperTrigger, observePaperStructure, observePaperCorridor, canUseStructureInsteadOfEma, isConfirmedRoot, measuredTaker, evaluateTakerContext, monitoringState, STRATEGY_KEYS, getEffectiveOiTrend, extractHftMetrics, extractMtfAccumulation, normalizeCoinContext, classifyBucket, evaluateEngines, assignSubBot };
});

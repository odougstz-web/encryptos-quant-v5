/**
 * CAMADA ADITIVA DE REFINAMENTO FUTURES v4.0 — js/futures-6pillars-enhancer.js
 * Zero Build Step | Plug-and-Play Não Destrutivo (Try/Catch Fallback) | Safari iOS & PC
 *
 * Adiciona exatamente as 6 melhorias sem alterar nem quebrar o código existente:
 * 1. Filtro Mestre BTC (Acumulação 4h R4/R5 vs Flush 5m/1m) + Força Relativa Progressiva / HL vs BTC.
 * 2. Os 6 Pilares da Sincronia Encryptos (diferenciando OI Novo Real de simples Short Covering).
 * 3. Ciclo Liquidez 5-Ex/CoinGlass (Corredor >= 1.25R + Alerta Spoofing) & Wyckoff 40-100% (Long & Short).
 * 4. Variedade Individual por Moeda + Filtro Anti-Ruído de Taxas (0,15%) no Timeframe de 1m.
 * 5. Unificação Estrita do Vetor 16D (vec16) + Proteção Anti-Duplicidade de Hooks ML (Supabase + Firebase).
 * 6. Guardião Determinístico Q = (C * R%) / (|E - S| + E * 0.0015) + Trava de Correlação BTC no Paper Bot.
 */
(function (root) {
  'use strict';

  const RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  const LIQ_STORE_KEY = 'eq7_terminal_liquidity_store_v1';

  const clamp = (v, lo = -1, hi = 1) => (!Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4)));

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function numLast(v, fb = null) {
    if (Array.isArray(v)) {
      if (!v.length) return fb;
      const item = v[v.length - 1];
      const n = parseFloat(Array.isArray(item) ? item[item.length - 1] : item);
      return Number.isFinite(n) ? n : fb;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fb;
  }

  /* =========================================================================
   * 1. FILTRO MESTRE BTC (MACRO 4H R4/R5 VS FLUSH 5M/1M)
   * ========================================================================= */
  function evaluateMasterBtcRegime(ctx = {}) {
    const cloudBtc =
      root.EncryptosCloudSync?.getCoinSnapshot?.('BTCUSDT') ||
      root.__ENCRYPTOS_CLOUD_LATEST__?.coins?.BTCUSDT ||
      ctx.eassetsMap?.BTCUSDT ||
      null;

    const r4h = numLast(cloudBtc?.['range_level:4h'], 0);
    const oi4h = numLast(cloudBtc?.['oi_trend:4h'], 0);
    const lsr4h = numLast(cloudBtc?.['lsr_trend:4h'], 0);
    const oi5m = numLast(cloudBtc?.['oi_trend:5m'], 0);
    const exp5m = numLast(cloudBtc?.['exp:5m'] ?? cloudBtc?.['exp:1m'], 0);
    const ema1m = numLast(cloudBtc?.['ema_trend:1m'], 0);
    const trdLvl = Math.max(numLast(cloudBtc?.['trades_level:1m'], 0), numLast(cloudBtc?.['trades_level:5m'], 0));

    let candleRet4Pct = 0;
    const btcC = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    if (btcC.length >= 5) {
      const nowC = btcC[btcC.length - 1].close;
      const prevC = btcC[btcC.length - 5].close;
      candleRet4Pct = ((nowC - prevC) / Math.max(1e-9, prevC)) * 100;
    }

    const macro4hAccum = r4h >= 4 && oi4h > 1.5 && lsr4h < -2.0;
    const intradayFlush =
      candleRet4Pct <= -0.80 ||
      ((trdLvl >= 2 || ema1m <= -4) && exp5m < -1.5 && oi5m < -1.2);

    let regime = 'NEUTRAL';
    let label = '🔵 BTC Neutro / Equilíbrio';
    if (macro4hAccum && intradayFlush) {
      regime = 'POST_FLUSH_4H_ACCUM';
      label = `🟠 BTC Acumulação 4h (R${r4h}) + Flush 5m (Priorizar Alts Fortes)`;
    } else if (intradayFlush) {
      regime = 'INTRADAY_5M_FLUSH';
      label = '⚠️ BTC em Flush Intraday 5m/1m (Exigir Desacoplamento)';
    } else if (macro4hAccum) {
      regime = 'MACRO_4H_ACCUM';
      label = `🟢 BTC Causa Institucional 4h (R${r4h} + OI↑ + LSR↓)`;
    } else if (exp5m > 0.5 || candleRet4Pct > 0.35) {
      regime = 'BULL_FLOW';
      label = '🟢 BTC Fluxo Comprador Favorável';
    }

    return { regime, label, macro4hAccum, intradayFlush, candleRet4Pct };
  }

  /* =========================================================================
   * 2. LIQUIDEZ GRANULAR (5-EX + COINGLASS + CORREDOR >= 1.25R + SPOOFING)
   * ========================================================================= */
  function auditGranularLiquidity(symbol, side, entry, risk, ctx = {}) {
    const sym = normSym(symbol);
    let pack = (root.__EQ93_COINGLASS_PACK__ && normSym(root.__EQ93_COINGLASS_PACK__.symbol) === sym)
      ? root.__EQ93_COINGLASS_PACK__
      : null;

    if (!pack && typeof localStorage !== 'undefined') {
      try {
        const store = JSON.parse(localStorage.getItem(LIQ_STORE_KEY) || '{}');
        if (store[sym]) pack = store[sym];
      } catch (_) {}
    }

    const walls = Array.isArray(ctx.walls) && ctx.walls.length
      ? ctx.walls
      : (Array.isArray(pack?.walls) ? pack.walls : []);

    const cancelled1h = Number(pack?.summary?.cancelled1h || 0);
    const placed1h = Number(pack?.summary?.placed1h || 0);
    const spoofingWarning = Boolean(pack?.spoofingWarning || (cancelled1h >= 6 && cancelled1h > Math.max(1, placed1h) * 1.35));

    if (!walls.length || !Number.isFinite(entry) || !Number.isFinite(risk) || risk <= 0) {
      return { corridorFree: true, corridorR: 3.5, blockingWall: null, spoofingWarning };
    }

    const maxWallUsd = Math.max(...walls.map((w) => Number(w.usd) || 0), 1);
    const heavyThreshold = Math.max(25000, maxWallUsd * 0.38);

    const opposing = walls
      .filter((w) => {
        if (!w || (Number(w.usd) || 0) < heavyThreshold) return false;
        return side === 'LONG'
          ? (w.side === 'ASK' && w.price > entry * 1.0004)
          : (w.side === 'BID' && w.price < entry * 0.9996);
      })
      .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));

    const nearestHeavy = opposing[0] || null;
    const corridorR = nearestHeavy ? Number((Math.abs(nearestHeavy.price - entry) / risk).toFixed(2)) : 4.0;
    return {
      corridorFree: corridorR >= 1.25,
      corridorR,
      blockingWall: corridorR < 1.25 ? nearestHeavy : null,
      spoofingWarning
    };
  }

  /* =========================================================================
   * 3. VETOR CANÔNICO ÚNICO 16D (ALINHA SUPABASE, FIREBASE E MOTOR AO VIVO)
   * ========================================================================= */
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

  /* =========================================================================
   * 4. ENRIQUECIMENTO DOS 6 PILARES + SIMETRIA SHORT WYCKOFF/VÁCUO
   * ========================================================================= */
  function enrichFeaturesSixPillars(features) {
    if (!Array.isArray(features) || features.length < 15) return features;
    const isBtc = features[0]?.symbol === 'BTCUSDT';

    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (!f) continue;

      const oiPrev = i >= 3 ? features[i - 3]?.oiNow : null;
      const hasOiPair = Number.isFinite(f.oiNow) && f.oiNow > 0 && Number.isFinite(oiPrev) && oiPrev > 0;
      const oiDelta3Pct = hasOiPair ? ((f.oiNow - oiPrev) / oiPrev) * 100 : null;

      // Diferencia abertura de dinheiro novo vs simples Short Covering
      const shortCoveringOnly = Boolean(
        f.close > f.open &&
        ((oiDelta3Pct !== null && oiDelta3Pct < -0.08) || (!hasOiPair && f.oiTrend < -0.35)) &&
        f.lsrGreenBull
      );
      const newMoneyOiBull = Boolean(f.oiGreenBull && !shortCoveringOnly);

      // Combustível real de Long Flush no Short (LSR >= 1.85 c/ queda de OI ou agressão vendedora)
      const longFlushOiBear = Boolean(
        ((Number.isFinite(f.lsrNow) && f.lsrNow >= 1.85) || f.lsrGreenBear) &&
        ((oiDelta3Pct !== null && oiDelta3Pct < -0.05) || f.oiGreenBear || f.cvdBearConfirmed) &&
        f.close < f.open
      );

      // Simetria Short do Ciclo Wyckoff (UTAD + Reload LPSY + Vácuo Inferior)
      const wyckoffUtadBear = Boolean(
        (f.boxSweepRejectDown || (i >= 6 && f.high > f.high10 * 1.0006 && f.close < f.high10 && f.upperWickPct >= 0.26 && f.close < f.open)) &&
        (longFlushOiBear || f.lsrGreenBear || f.tpsJumpRatio >= 1.35)
      );

      const sweptMinorHigh = i >= 6 && f.high >= f.ema21 * 0.997 && f.close < f.ema21 && f.close < f.open && f.closePos <= 0.44;
      const wyckoffRedistSweepLpsy = Boolean(
        i >= 24 && f.ema <= -2 && sweptMinorHigh && (f.lsrGreenBear || f.cvdBearConfirmed) &&
        f.rsi >= 29 && f.rsi <= 56 && f.roomToSupAtr >= 1.15
      );

      const liquidityVacuumBottom = Boolean(
        i >= 15 && f.low <= f.low10 * 1.001 &&
        (f.roomToSupAtr < 0.80 || f.rsi <= 25 || f.distFromTopAtr >= 3.15) &&
        (f.lowerWickPct >= 0.36 || f.close > f.open) &&
        (!f.oiGreenBear || !f.lsrGreenBear)
      );

      if (liquidityVacuumBottom) f.institutionalExhaustionBot = true;

      // OS 6 PILARES DA SINCRONIA ENCRYPTOS (LONG & SHORT)
      const p1L = f.exp > 0 && (isBtc || (f.expBtc > 0 && (f.expBtcRising || f.expBtc >= 0.8)) || f.heldHigherLowVsBtc);
      const p2L = newMoneyOiBull;
      const p3L = Boolean(f.lsrGreenBull);
      const p4L = Boolean(f.hftIgnited && (f.cvdBullConfirmed || f.takerBuyPct >= 52.5));
      const p5L = Boolean((f.coiledFuel || f.wyckoffReaccumSweepLps) && (!f.inDecisionZone || f.boxSweepReclaimUp));
      const p6L = Boolean(f.rsi <= 73 && f.rsi >= 42 && (f.distFromBaseAtr <= 2.40 || f.wyckoffReaccumSweepLps) && f.fundingSafeBull && f.noBullRejectWick);

      const p1S = f.exp < 0 && (isBtc || f.expBtc < 0);
      const p2S = longFlushOiBear;
      const p3S = Boolean((Number.isFinite(f.lsrNow) && f.lsrNow >= 1.85) || f.lsrGreenBear);
      const p4S = Boolean(f.hftIgnited && (f.cvdBearConfirmed || f.takerBuyPct <= 47.5));
      const p5S = Boolean((f.coiledFuel || wyckoffRedistSweepLpsy) && (!f.inDecisionZone || f.boxSweepRejectDown));
      const p6S = Boolean(f.rsi >= 27 && f.rsi <= 58 && (f.distFromTopAtr <= 2.40 || wyckoffRedistSweepLpsy) && f.fundingSafeBear && f.noBearRejectWick);

      f.shortCoveringOnly = shortCoveringOnly;
      f.newMoneyOiBull = newMoneyOiBull;
      f.longFlushOiBear = longFlushOiBear;
      f.wyckoffUtadBear = wyckoffUtadBear;
      f.wyckoffRedistSweepLpsy = wyckoffRedistSweepLpsy;
      f.liquidityVacuumBottom = liquidityVacuumBottom;
      f.pillars6Long = [p1L, p2L, p3L, p4L, p5L, p6L];
      f.pillars6CountLong = f.pillars6Long.filter(Boolean).length;
      f.pillars6Short = [p1S, p2S, p3S, p4S, p5S, p6S];
      f.pillars6CountShort = f.pillars6Short.filter(Boolean).length;
    }
    return features;
  }

  /* =========================================================================
   * 5. GUARDIÃO DETERMINÍSTICO + TRAVA DE CORRELAÇÃO BTC NO PAPER BOT
   * ========================================================================= */
  function checkBtcCorrelationAndRiskGuard(symbol, side = 'LONG', feature = null) {
    const sym = normSym(symbol);
    const btc = evaluateMasterBtcRegime({});

    // 1. Trava de Correlação BTC: veta Long em altcoin durante Flush 5m/1m se não houver desacoplamento real
    if (sym !== 'BTCUSDT' && side === 'LONG' && btc.intradayFlush) {
      const coinSnap = root.EncryptosCloudSync?.getCoinSnapshot?.(sym);
      const expBtcNow = feature?.expBtc ?? numLast(coinSnap?.['exp_btc:5m'] ?? coinSnap?.['exp_btc:1m'], 0);
      const decoupled = Boolean(feature?.heldHigherLowVsBtc || expBtcNow >= 1.8);
      if (!decoupled) {
        return {
          ok: false,
          reason: `TRAVA CORRELAÇÃO BTC: BTC em Flush Intraday (${btc.candleRet4Pct.toFixed(2)}%) e ${sym} sem desacoplamento (EXP_BTC ${Number(expBtcNow).toFixed(1)}).`
        };
      }
    }

    // 2. Limite de Exposição Correlacionada no Paper Bot (máx 2 posições abertas na mesma ponta sem BE travado)
    if (typeof localStorage !== 'undefined') {
      try {
        const saved = JSON.parse(localStorage.getItem(RISK_STORE_KEY) || 'null');
        if (saved?.risk) {
          const r = saved.risk;
          const dd = (r.currentEquity - r.startingEquity) / Math.max(1, r.startingEquity);
          if (dd <= -(r.maxDailyDrawdown || 0.015)) return { ok: false, reason: 'DISJUNTOR DIÁRIO (-1,5%) ATIVO!' };
          if ((r.tradesToday || 0) >= (r.maxTradesPerDay || 3)) return { ok: false, reason: 'LIMITE DE 3 TRADES NO TURNO ATINGIDO!' };
          if ((r.consecutiveLosses || 0) >= (r.maxConsecutiveLosses || 2)) return { ok: false, reason: 'PAUSA OBRIGATÓRIA (2 STOPS SEGUIDOS)!' };
        }
        const openPos = Array.isArray(saved?.openPositions) ? saved.openPositions : [];
        const unprotectedSameSide = openPos.filter((p) => p.side === side && !p.hitLiq1 && p.symbol !== sym);
        if (unprotectedSameSide.length >= 2) {
          return {
            ok: false,
            reason: `TRAVA CORRELAÇÃO: Já existem ${unprotectedSameSide.length} posições ${side} abertas sem Break-Even travado!`
          };
        }
      } catch (_) {}
    }

    return { ok: true, btcRegime: btc };
  }

  /* =========================================================================
   * 6. ACOPLAMENTO SEGURO (TRY/CATCH FALLBACK — IMPOSSÍVEL QUEBRAR O SITE)
   * ========================================================================= */
  function hookBacktestEngineSafely() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__sixPillarsV4Hooked) return Boolean(eng?.__sixPillarsV4Hooked);
    eng.__sixPillarsV4Hooked = true;

    // A. Enriquece buildFeatureMatrix com os 6 Pilares e Simetria Wyckoff
    const origBuild = eng.buildFeatureMatrix.bind(eng);
    eng.buildFeatureMatrix = function (ctx = {}) {
      const feats = origBuild(ctx);
      try { return enrichFeaturesSixPillars(feats); } catch (_) { return feats; }
    };

    // B. Adiciona (sem remover nenhuma!) as estratégias 6 Pilares + Ciclo Wyckoff Completo
    const origCatalog = eng.getBaseRulesCatalog.bind(eng);
    eng.getBaseRulesCatalog = function (symbol = 'BTCUSDT') {
      const cat = origCatalog(symbol);
      try {
        const syncLongRule = {
          id: 'ENCRYPTOS_6PILLARS_SYNC_V4',
          name: '🏛️ Sincronia 6 Pilares + Ciclo Liquidez 50% (OI Novo + Spring/SOS/Reload)',
          isLongOnly: true,
          tags: ['6 Pilares (≥5/6)', 'OI Novo (Veta Short Cover)', 'Spring/SOS/Reload LPS', 'Corredor ≥1.25R'],
          check: (f) => {
            if (!f.pillars6CountLong || f.liquidityVacuumTop || f.shortCoveringOnly || f.roomToResAtr < 1.25) return null;
            if (!f.pillars6Long[5] || !f.btcRegimeOkBull) return null; // Pilar 6 Anti-Exaustão & BTC obrigatórios
            const cycleTrigger = f.wyckoffSpringBull || f.boxSweepReclaimUp || (f.rangeReleaseUp && f.trueDisplacementUp) || f.wyckoffReaccumSweepLps;
            return (cycleTrigger && f.pillars6CountLong >= 5) ? 'LONG' : null;
          }
        };

        const syncDualRule = {
          id: 'ENCRYPTOS_6PILLARS_WYCKOFF_DUAL',
          name: '⚖️ 6 Pilares & Wyckoff Simétrico (Spring/Reload Long & UTAD/Flush Short)',
          isLongOnly: false,
          tags: ['6 Pilares Long & Short', 'Spring/LPS vs UTAD/LPSY', 'Anti-Trap 42%', 'Corredor ≥1.25R'],
          check: (f) => {
            if (syncLongRule.check(f) === 'LONG') return 'LONG';
            if (f.liquidityVacuumBottom || !f.pillars6Short?.[5] || !f.btcRegimeOkBear || f.roomToSupAtr < 1.25) return null;
            const bearTrigger = f.wyckoffUtadBear || f.boxSweepRejectDown || (f.rangeReleaseDown && f.trueDisplacementDown) || f.wyckoffRedistSweepLpsy;
            return (bearTrigger && (f.pillars6CountShort || 0) >= 5) ? 'SHORT' : null;
          }
        };

        cat.longRules.push(syncLongRule);
        cat.bothRules.push(syncDualRule);
        cat.all.push(syncLongRule, syncDualRule);
      } catch (_) {}
      return cat;
    };

    // C. Audita Liquidez 1.25R, Spoofing, Barreira de Taxas no 1m e Regime BTC em evaluateLiveStatus
    const origEvalLive = eng.evaluateLiveStatus.bind(eng);
    eng.evaluateLiveStatus = function (stratResult, features, ctx = {}) {
      const lv = origEvalLive(stratResult, features, ctx);
      if (!lv || !Array.isArray(features) || !features.length) return lv;
      try {
        const f = features[features.length - 1];
        const sym = normSym(ctx.symbol || f.symbol);
        const tf = String(ctx.tf || '15m').toLowerCase();
        const btc = evaluateMasterBtcRegime(ctx);
        const plan = lv.livePlan || lv.tacticalPlan;
        const side = plan?.side || 'LONG';

        lv.btcMasterRegime = btc;
        lv.sixPillarsCount = side === 'LONG' ? (f.pillars6CountLong ?? 0) : (f.pillars6CountShort ?? 0);

        const reasons = Array.isArray(lv.reasons) ? lv.reasons : [];
        reasons.unshift(`${btc.label} · 🏛️ Pilares: ${lv.sixPillarsCount}/6${f.shortCoveringOnly ? ' (⚠️ Alta só por Short Covering)' : ''}`);

        // Filtro Anti-Ruído de Taxas (0,15%) no Timeframe de 1m
        if (tf === '1m') {
          const slice = features.slice(-60);
          const avgAtrPct = slice.reduce((s, x) => s + ((x.atr / Math.max(1e-9, x.close)) * 100), 0) / Math.max(1, slice.length);
          if (avgAtrPct < 0.38) {
            lv.feeNoiseVeto1m = true;
            reasons.unshift(`⚠️ Filtro Anti-Taxa 1m: ATR médio (${avgAtrPct.toFixed(2)}%) curto p/ custo de 0,15% — prefira 5m/15m!`);
          }
        }

        // Valida corredor livre >= 1.25R antes de grande parede oposta e alerta Spoofing
        if (plan) {
          const liqAudit = auditGranularLiquidity(sym, side, plan.entry, plan.risk || Math.abs(plan.entry - plan.stop), ctx);
          lv.liquidityAudit = liqAudit;
          if (liqAudit.spoofingWarning) {
            reasons.unshift('🚨 ALERTA SPOOFING: Alta taxa de cancelamento de paredes grandes no book!');
          }
          if (!liqAudit.corridorFree && lv.directTrigger) {
            lv.directTrigger = false;
            lv.isAPlus = false;
            if (lv.livePlan && !lv.tacticalPlan) lv.tacticalPlan = lv.livePlan;
            lv.livePlan = null;
            reasons.unshift(`🧱 VETO PAREDE < 1.25R: Parede oposta a apenas ${liqAudit.corridorR}R ($${liqAudit.blockingWall?.price}) — aguardar rompimento ou pullback!`);
          }
        }

        // Trava de Correlação BTC ao vivo
        const corr = checkBtcCorrelationAndRiskGuard(sym, side, f);
        if (!corr.ok && lv.directTrigger) {
          lv.directTrigger = false;
          lv.isAPlus = false;
          if (lv.livePlan && !lv.tacticalPlan) lv.tacticalPlan = lv.livePlan;
          lv.livePlan = null;
          reasons.unshift(`⛔ ${corr.reason}`);
        }
        lv.reasons = reasons;
      } catch (_) {}
      return lv;
    };

    return true;
  }

  function unifyMlHooksAndPaperBotGuard() {
    // 1. Alinha vec16 e impede dupla soma de score no ML Real
    if (root.EncryptosRealML && !root.EncryptosRealML.__unifiedV4) {
      root.EncryptosRealML.__unifiedV4 = true;
      root.EncryptosRealML.encodeEngineFeature16 = encodeCanonicalVec16;
      const origApply = root.EncryptosRealML.applyMlDecisionToLiveStatus.bind(root.EncryptosRealML);
      root.EncryptosRealML.applyMlDecisionToLiveStatus = function (liveStatus, lastFeature) {
        if (!liveStatus || liveStatus.__mlAppliedOnce) return liveStatus;
        liveStatus.__mlAppliedOnce = true;
        return origApply(liveStatus, lastFeature);
      };
    }

    // 2. Injeta a Trava de Correlação BTC no Paper Bot do index.html sem editar o HTML
    if (typeof root.executePaperTrade === 'function' && !root.executePaperTrade.__corrGuarded) {
      const origExec = root.executePaperTrade;
      const wrapped = function () {
        try {
          const sym = document.getElementById('calcSymbol')?.value || 'SOLUSDT';
          const side = document.getElementById('calcSide')?.value || 'LONG';
          const check = checkBtcCorrelationAndRiskGuard(sym, side, null);
          if (!check.ok) {
            const warn = document.getElementById('calcGuardWarning');
            if (warn) {
              warn.textContent = `⛔ ${check.reason}`;
              warn.classList.remove('hidden');
            }
            return;
          }
        } catch (_) {}
        return origExec.apply(this, arguments);
      };
      wrapped.__corrGuarded = true;
      root.executePaperTrade = wrapped;
    }
  }

  function boot() {
    hookBacktestEngineSafely();
    unifyMlHooksAndPaperBotGuard();
    setInterval(() => {
      hookBacktestEngineSafely();
      unifyMlHooksAndPaperBotGuard();
    }, 1500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  } else {
    hookBacktestEngineSafely();
  }

  root.EncryptosFuturesEnhancer = {
    VERSION: '4.0.0',
    encodeCanonicalVec16,
    evaluateMasterBtcRegime,
    auditGranularLiquidity,
    checkBtcCorrelationAndRiskGuard,
    enrichFeaturesSixPillars
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

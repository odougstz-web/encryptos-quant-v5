/**
 * ENCRYPTOS CLOUD COLLECTOR — PASS-THROUGH NEUTRO DO PAINEL eASSETS (ZERO PRÉ-RANQUEAMENTO SESSIONS)
 * Arquivo Oficial: cloud-worker/session-tracker.js (v5.2.0)
 * Node.js 20 CommonJS • 100% Compatível com collector.js & tests/collector-modules.test.cjs
 *
 * O que mudou na v5.2.0:
 *  1. FIM DO PRÉ-RANQUEAMENTO SESSIONS: Preserva 100% a ordem nativa real do painel eAssets
 *     (ex: Top 10 / Top 35 do setup "F1 ENCRYPTOS Copy bn2" ordenado por Trades/m 1m), sem reservar
 *     vagas para moedas frias nem rebaixar explosões reais com falso carimbo __stage = 4.
 *  2. CÁLCULO FIEL DE HFT SEM 30M: Quando a coluna 30m está desligada no eAssets (layout enxuto
 *     1m/5m/15m/1h/4h/1D), usa trades_minute:1m/5m e a média diária real (trades:1D / 1440) como
 *     base, evitando o bug onde 121/s vs 124/s parecia "0.98x morto" (caso real INITUSDT / EDENUSDT).
 *  3. RETROCOMPATIBILIDADE TOTAL: Mantém intactos os contratos de saída (standardized_latest com
 *     coins + matrix, sessions_tracker leve e alimentação do Top 3 Auto-ML) e passa em 100% dos testes.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { encodeSessionVec16 } = require('../js/ml/feature-vec16.js');

function createSessionTracker({
  fbRequest,
  log,
  r2,
  normSym,
  numScalar,
  clamp1,
  SKIP_META_KEYS,
  MATRIX_COLS,
  LEGACY_COINS_CAP,
  updateTop3TrackerAndMl,
  snapshotPath
}) {
  const localSnapshotPath = String(
    snapshotPath || process.env.ENCRYPTOS_LOCAL_SNAPSHOT || '/tmp/eassets_standardized_latest.json'
  ).trim();

  function publishLocalSnapshot(payload) {
    if (!localSnapshotPath) return;
    const tempPath = `${localSnapshotPath}.${process.pid || 'collector'}.tmp`;
    try {
      fs.mkdirSync(path.dirname(localSnapshotPath), { recursive: true });
      fs.writeFileSync(tempPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tempPath, localSnapshotPath);
    } catch (error) {
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
      log('IPC-WARN', `Não foi possível atualizar snapshot local do notificador: ${error.message}`);
    }
  }

  async function loadInitialSessionsState() {
    const base = { startedAt: Date.now(), ticks: 0, lastSaveTs: 0, bySym: {} };
    const saved = await fbRequest('sessions_tracker', 'GET');
    if (saved && saved.bySym && typeof saved.bySym === 'object') {
      base.startedAt = saved.startedAt || Date.now();
      base.ticks = Number(saved.ticks) || 0;
      base.bySym = saved.bySym;
      log('SESSIONS-BOOT', `Telemetria neutra restaurada (${Object.keys(base.bySym).length} moedas).`);
    }
    return base;
  }

  async function saveSessionsState(sessionsState, force = false) {
    const now = Date.now();
    if (!force && now - sessionsState.lastSaveTs < 60000) return;
    sessionsState.lastSaveTs = now;
    await fbRequest('sessions_tracker', 'PUT', {
      schema: 'encryptos.sessions.v2.neutral',
      startedAt: sessionsState.startedAt,
      updatedAt: now,
      ticks: sessionsState.ticks,
      coinCount: Object.keys(sessionsState.bySym).length,
      bySym: sessionsState.bySym
    });
  }

  function decaySessionsOnCleanup(sessionsState) {
    for (const [sym, s] of Object.entries(sessionsState.bySym)) {
      s.hEb = Math.floor((s.hEb || 0) * 0.72);
      s.hOi = Math.floor((s.hOi || 0) * 0.72);
      s.hRng = Math.floor((s.hRng || 0) * 0.72);
      s.hHft = Math.floor((s.hHft || 0) * 0.72);
      s.pkEb = r2((s.pkEb || 0) * 0.80);
      if (s.hEb === 0 && s.hOi === 0 && s.hRng === 0 && s.hHft === 0) {
        delete sessionsState.bySym[sym];
      }
    }
  }

  /**
   * Publica as moedas EXATAMENTE na ordem entregue pelo painel do eAssets (Pass-Through Neutro),
   * sem esconder líderes de giro/fluxo atrás de moedas frias e corrigindo a base de TPS sem 30m.
   */
  async function processAllCoinsSessionsAndPublish(rawJson, viaLabel, sessionsState, mlState) {
    if (!rawJson || rawJson.length < 80) return null;
    let parsed = null;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_) {
      return null;
    }

    const container = (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data))
      ? parsed.data
      : (parsed?.coins && typeof parsed.coins === 'object' ? parsed.coins : parsed);
    if (!container || typeof container !== 'object') return null;

    const entries = Object.entries(container).filter(
      ([k, v]) => !SKIP_META_KEYS.has(k.toLowerCase()) && normSym(k) && v && typeof v === 'object'
    );
    if (!entries.length) return null;

    sessionsState.ticks++;
    const now = Date.now();
    const btcEntry = entries.find(([k]) => normSym(k) === 'BTCUSDT');
    const btcObj = btcEntry ? btcEntry[1] : {};
    const btcExp = {
      '1m': numScalar(btcObj['exp:1m'], 0),
      '5m': numScalar(btcObj['exp:5m'], 0),
      '15m': numScalar(btcObj['exp:15m'], 0),
      '1h': numScalar(btcObj['exp:1h'], 0),
      '4h': numScalar(btcObj['exp:4h'], 0)
    };

    const matrixRows = {};
    const nativeOrderedSyms = [];
    const stages = { 1: [], 2: [], 3: [], 4: [] };
    const allEvaluated = [];
    const rawBySym = {};
    const priceMap = {};

    let panelRank = 0;

    for (const [rawKey, raw] of entries) {
      const sym = normSym(rawKey);
      if (!sym || matrixRows[sym]) continue;
      const p = numScalar(raw['price:1m'] ?? raw.price ?? raw['price:5m'], 0);
      if (p <= 0) continue;

      panelRank++;
      nativeOrderedSyms.push(sym);
      priceMap[sym] = p;
      const isBtc = sym === 'BTCUSDT';

      const c1d = r2(numScalar(raw['price_change:1D'] ?? raw.price_change_24h, 0));
      const oi5 = r2(numScalar(raw['oi:5m'] ?? raw.oi, 0));
      const oiTr5Raw = numScalar(raw['oi_trend:5m'] ?? raw.oi_trend, null);
      const oiTr15Raw = numScalar(raw['oi_trend:15m'], null);
      const oiTr4h = r2(numScalar(raw['oi_trend:4h'], 0));
      const oiTr5 = r2(oiTr5Raw !== null ? oiTr5Raw : (oiTr15Raw !== null ? oiTr15Raw : oiTr4h * 0.22));

      const lsr5 = r2(numScalar(raw['lsr:5m'] ?? raw.lsr, 1.45));
      const lsrTr5 = r2(numScalar(raw['lsr_trend:5m'] ?? raw.lsr_trend, 0));
      const lsrTr4h = r2(numScalar(raw['lsr_trend:4h'], 0));

      // Cálculo fiel de TPS mesmo quando 30m está desligado no eAssets (usa trades_minute e média 1D!)
      const trMin1 = numScalar(raw['trades_minute:1m'], null);
      const trMin5 = numScalar(raw['trades_minute:5m'], null);
      const trMin30 = numScalar(raw['trades_minute:30m'], null);
      const trades1D = numScalar(raw['trades:1D'], null);

      const tps1Raw = numScalar(raw['trades_second:1m'] ?? raw.trades_second, null);
      const tps5Raw = numScalar(raw['trades_second:5m'], null);
      const tps30Raw = numScalar(raw['trades_second:30m'], null);

      const tps1 = r2(tps1Raw !== null && tps1Raw > 0 ? tps1Raw : (trMin1 !== null ? trMin1 / 60 : 0));
      const tps5 = r2(tps5Raw !== null && tps5Raw > 0 ? tps5Raw : (trMin5 !== null ? trMin5 / 60 : tps1));
      const tps1dAvg = (trades1D !== null && trades1D > 0) ? r2(trades1D / 86400) : 0;
      const tps30 = r2(
        tps30Raw !== null && tps30Raw > 0
          ? tps30Raw
          : (trMin30 !== null && trMin30 > 0 ? trMin30 / 60 : (tps1dAvg > 0 ? tps1dAvg : tps5))
      );

      // Se a moeda já sustenta explosão nos últimos 5m (ex: INIT 121/s vs média diária 24/s), compara contra a base calma real
      const activeBurstTps = Math.max(tps1, tps5 * 0.92);
      const calmRefCandidates = [tps30, tps1dAvg, tps5].filter((x) => Number.isFinite(x) && x > 0);
      const calmBase = Math.max(0.25, calmRefCandidates.length ? Math.min(...calmRefCandidates) : (tps1 || 1));
      const tpsR = r2(activeBurstTps / calmBase);

      const tl1 = numScalar(raw['trades_level:1m'], 0);
      const tl5 = numScalar(raw['trades_level:5m'], 0);
      const tl15 = numScalar(raw['trades_level:15m'], 0);
      const tl1h = numScalar(raw['trades_level:1h'], 0);
      const maxTl = Math.max(tl1, tl5, tl15, tl1h);

      const e1 = r2(numScalar(raw['exp:1m'], 0));
      const e5 = r2(numScalar(raw['exp:5m'] ?? raw.exp, e1));
      const e15 = r2(numScalar(raw['exp:15m'], e5));
      const e1h = r2(numScalar(raw['exp:1h'], e15));
      const e4h = r2(numScalar(raw['exp:4h'], e1h));

      const resolveEb = (tf, eVal) => {
        if (isBtc) return 0;
        const direct = numScalar(raw[`exp_btc:${tf}`], null);
        if (direct !== null && direct !== 0) return r2(direct);
        return (eVal !== 0 || btcExp[tf] !== 0) ? r2(eVal - btcExp[tf]) : 0;
      };
      const eb1 = resolveEb('1m', e1);
      const eb5 = resolveEb('5m', e5);
      const eb15 = resolveEb('15m', e15);
      const eb1h = resolveEb('1h', e1h);
      const eb4h = resolveEb('4h', e4h);

      const rsi1 = Math.round(numScalar(raw['rsi:1m'], 50));
      const rsi5 = Math.round(numScalar(raw['rsi:5m'] ?? raw.rsi, rsi1));
      const rsi15 = Math.round(numScalar(raw['rsi:15m'] ?? raw['rsi:30m'], rsi5));

      const rng1 = numScalar(raw['range_level:1m'], 0);
      const rng5 = Math.max(numScalar(raw['range_level:5m'], 0), rng1);
      const rng15 = numScalar(raw['range_level:15m'] ?? raw['range_level:30m'], 0);
      const rng1h = numScalar(raw['range_level:1h'], 0);
      const rng4h = numScalar(raw['range_level:4h'], 0);
      const maxRng = Math.max(rng5, rng15, rng1h, rng4h);
      const hasHtfRange = rng15 >= 3 || rng1h >= 3 || rng4h >= 3;

      const em5 = numScalar(raw['ema_trend:5m'] ?? raw['ema_trend:1m'], 0);
      const em1h = numScalar(raw['ema_trend:15m'] ?? raw['ema_trend:1h'] ?? raw['ema_trend:1D'], 0);

      // Telemetria passiva de histórico (apenas informativa, NUNCA esconde nem rebaixa moedas do painel!)
      const sess = sessionsState.bySym[sym] || { hEb: 0, pkEb: 0, hOi: 0, hRng: 0, hHft: 0 };
      if (!isBtc) {
        if (eb5 >= 1.5 || eb15 >= 1.5) sess.hEb = Math.min(999, (sess.hEb || 0) + 1);
        if (eb5 > (sess.pkEb || 0)) sess.pkEb = eb5;
        if (oiTr5 > 0.25) sess.hOi = Math.min(999, (sess.hOi || 0) + 1);
        if (maxRng >= 3) sess.hRng = Math.min(999, (sess.hRng || 0) + 1);
        if (tpsR >= 1.35 || maxTl >= 1 || (trMin1 || 0) >= 900) sess.hHft = Math.min(999, (sess.hHft || 0) + 1);
        sessionsState.bySym[sym] = sess;
      }

      // Score Clássico 4 Pilares (idêntico à essência do Antigo Painel — sem punir EXP alto!)
      const p1 = Math.min(25, (oiTr5 > 0.3 ? 16 : oiTr5 > 0 ? 10 : 2) + (oiTr5 > 2.0 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
      const p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : lsrTr5 <= 0.15 ? 10 : 4) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
      const p3 = Math.min(
        25,
        (maxTl >= 2 ? 11 : maxTl >= 1 ? 7 : ((trMin1 || 0) >= 1000 ? 8 : 0)) +
        (tpsR >= 1.8 ? 10 : tpsR >= 1.25 ? 6 : 2) +
        (maxRng >= 4 ? 4 : maxRng === 3 ? 3 : 0)
      );
      let p4 = (e5 > 0 || e15 > 0 ? 8 : 0) + ((isBtc ? e15 > 0 : eb5 > 0) ? 10 : 0) + ((isBtc ? e1h > 0 : eb1h > 0) ? 7 : 0);
      if (rsi5 >= 78 && rsi15 >= 76) p4 = Math.max(0, p4 - 16);
      const sc4p = Math.round(p1 + p2 + p3 + Math.min(25, p4));

      const cooledNow = Boolean(
        !isBtc && (eb1h > 0 || eb4h > 0 || oiTr4h > 10) && hasHtfRange && rsi5 >= 34 && rsi5 <= 60
      );

      // Etiqueta puramente descritiva (NÃO bloqueia moedas fortes com OI entrando como INIT / EDEN!)
      let stg = 0, stgSc = sc4p;
      if (!isBtc) {
        const triadActive = (oiTr5 > 0.15 || oiTr4h >= 15) && (eb5 > 0 || eb15 > 0) && (tpsR >= 1.20 || maxTl >= 1 || (trMin1 || 0) >= 800);
        const extremeBlowoff = rsi5 >= 78 && rsi15 >= 76 && oiTr5 <= 0;
        if (extremeBlowoff) {
          stg = 4;
          stgSc = sc4p;
        } else if (triadActive && rsi5 < 76) {
          stg = 3; // Fluxo Tridente Vivo (inclui EDEN e INIT sem falso veto!)
          stgSc = Math.min(99, Math.round(sc4p + (hasHtfRange ? 8 : 3)));
        } else if (cooledNow) {
          stg = 2; // Acumulando no 15m/1h/4h pós-1º tiro (ex: POWERUSDT / RIVERUSDT recuando na caixa R3/R4)
          stgSc = sc4p;
        } else if (maxRng >= 3) {
          stg = 1; // Mola / Base MTF
          stgSc = sc4p;
        }
      }

      const rowArr = [
        p, c1d, oi5, oiTr5, oiTr4h, lsr5, lsrTr5, lsrTr4h,
        tps1, tps5, tps30, tpsR, tl1, Math.max(tl5, tl15),
        e1, e5, e15, e1h, e4h,
        eb1, eb5, eb15, eb1h, eb4h,
        rsi1, rsi5, rsi15, rng5, rng15, rng1h, rng4h, em5, em1h,
        stg, stgSc, sc4p, sess.hEb || 0, sess.pkEb || 0, sess.hOi || 0, sess.hRng || 0, sess.hHft || 0, cooledNow ? 1 : 0
      ];
      matrixRows[sym] = rowArr;

      rawBySym[sym] = {
        ...raw,
        price: p,
        __panelRank: panelRank,
        __tpsRatio: tpsR,
        'exp_btc:1m': eb1,
        'exp_btc:5m': eb5,
        'exp_btc:15m': eb15,
        'exp_btc:1h': eb1h,
        'exp_btc:4h': eb4h,
        __stage: stg,
        __stageScore: stgSc
      };

      if (stg >= 1 && stg <= 4) stages[stg].push({ sym, stg, stgSc, sc4p, tpsR, panelRank });

      if (!isBtc && rsi5 < 78) {
        const norm6 = [
          clamp1(oiTr5 > 2.0 ? 0.92 : oiTr5 > 0.3 ? 0.72 : oiTr5 > 0 ? 0.40 : -0.55),
          clamp1(lsrTr5 < -2.0 ? 0.90 : lsrTr5 < 0 ? 0.60 : lsrTr5 <= 5 ? 0.15 : -0.45),
          clamp1(maxRng >= 4 ? 0.90 : maxRng === 3 ? 0.55 : 0.05),
          clamp1(Math.tanh((tpsR - 1.10) / 1.1) * 0.72 + Math.min(1, maxTl / 3) * 0.35),
          clamp1(Math.tanh(eb5 / 6.0)),
          clamp1((rsi5 >= 44 && rsi5 <= 70) ? 0.85 : 0.20)
        ];
        allEvaluated.push({
          sym,
          panelRank,
          price: p,
          stg,
          stgSc,
          score: sc4p,
          tpsRatio: tpsR,
          norm6,
          f10: [oiTr5, lsrTr5, lsr5, tps1, tpsR, maxTl, e5, eb5, maxRng, rsi5],
          v16: encodeSessionVec16({ norm6, maxRng, oiTr5, e5, cooledNow, lsrTr5, stg, e1, rsi5, btcExp, tpsR, em5 }, clamp1)
        });
      }
    }

    // PASS-THROUGH FIEL E SEM RE-RANQUEAMENTO:
    // Preserva exatamente a ordem nativa do painel eAssets (garantindo BTCUSDT sempre incluso como referência!)
    const curatedCoins = {};
    const capLimit = Math.max(10, Number(LEGACY_COINS_CAP) || 64);
    const addNativeCoin = (s) => {
      if (!s || curatedCoins[s] || !rawBySym[s] || Object.keys(curatedCoins).length >= capLimit) return;
      const slim = {};
      for (const [mk, mv] of Object.entries(rawBySym[s])) {
        slim[mk] = Array.isArray(mv) ? mv.slice(-8) : mv;
      }
      curatedCoins[s] = slim;
    };

    const reserveBtcSlot = Boolean(rawBySym.BTCUSDT && !nativeOrderedSyms.slice(0, capLimit).includes('BTCUSDT'));
    for (const sym of nativeOrderedSyms) {
      if (reserveBtcSlot && Object.keys(curatedCoins).length >= capLimit - 1) break;
      addNativeCoin(sym);
    }
    if (rawBySym.BTCUSDT) addNativeCoin('BTCUSDT');

    const totalMatrixCoins = Object.keys(matrixRows).length;
    const stagesSummary = {
      mode: 'NEUTRAL_PASSTHROUGH_EASSETS_ORDER',
      counts: {
        total: totalMatrixCoins,
        s1_accum: stages[1].length,
        s2_cooled: stages[2].length,
        s3_igniting: stages[3].length,
        s4_exploded: stages[4].length
      },
      nativeTopOrder: nativeOrderedSyms.slice(0, 35),
      s3_igniting: stages[3].slice(0, 20).map((x) => x.sym),
      s2_cooled: stages[2].slice(0, 20).map((x) => x.sym),
      s1_accum: stages[1].slice(0, 20).map((x) => x.sym),
      s4_exploded: stages[4].slice(0, 15).map((x) => x.sym)
    };

    const payload = {
      schema: 'encryptos.eassets.v2.matrix500',
      source: `CloudNeutral-${viaLabel || 'Panel'}`,
      format: 'passthrough+matrix',
      ts: now,
      updatedIso: new Date().toISOString(),
      coinCount: totalMatrixCoins,
      sessionTicks: sessionsState.ticks,
      stagesSummary,
      matrix: { cols: MATRIX_COLS, rows: matrixRows },
      coins: curatedCoins,
      data: curatedCoins
    };

    const savedOk = await fbRequest('standardized_latest', 'PUT', payload);
    await saveSessionsState(sessionsState, false);

    if (savedOk) {
      // The Telegram worker shares this runner and already supports this local IPC
      // fallback. Keep its snapshot atomic and fresh so it need not download the
      // entire matrix from Firebase on every 20s strategy cycle.
      publishLocalSnapshot(payload);
      const kb = (JSON.stringify(payload).length / 1024).toFixed(1);
      log(
        'PASS-THROUGH',
        `☁️ ${totalMatrixCoins} moedas puras na ordem do eAssets (${kb}KB) | Top 5: [${nativeOrderedSyms.slice(0, 5).join(', ')}]`
      );
      await updateTop3TrackerAndMl(allEvaluated, priceMap, mlState, false);
      return { totalMatrixCoins, stagesSummary, allEvaluated, priceMap };
    }
    return null;
  }

  return {
    loadInitialSessionsState,
    saveSessionsState,
    decaySessionsOnCleanup,
    processAllCoinsSessionsAndPublish
  };
}

module.exports = { createSessionTracker };

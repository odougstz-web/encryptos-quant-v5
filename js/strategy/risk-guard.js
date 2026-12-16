(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalRisk = function (__eqDeps) {

    function finitePaper(values, fallback) {
      for (const value of values) {
        if (value === null || value === undefined || value === '') continue;
        const n = Number(value);
        if (Number.isFinite(n)) return n;
      }
      return fallback === undefined ? null : fallback;
    }

    function timestampPaper(value) {
      if (value === null || value === undefined || value === '') return 0;
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) return n > 100000000000 ? Math.floor(n) : Math.floor(n * 1000);
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }

    function escapePaperHtml(value) {
      return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
      });
    }

    function moneyPaper(value, digits) {
      if (value === null || value === undefined || value === '') return '—';
      const n = Number(value);
      return Number.isFinite(n) ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: digits === undefined ? 2 : digits, maximumFractionDigits: digits === undefined ? 2 : digits }) : '—';
    }

    function pctPaper(value) {
      if (value === null || value === undefined || value === '') return '—';
      const n = Number(value);
      return Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(2) + '%' : '—';
    }

    function netPaperLeg(side, entry, exit, qty, feeFrac) {
      const dir = String(side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
      const gross = (exit - entry) * dir * qty;
      const fees = (entry + exit) * qty * ((Number(feeFrac) || 0.0015) / 2);
      return { gross: gross, fees: fees, net: gross - fees };
    }

    function normalizeClosedTrade(record, source) {
      if (!record || !record.symbol) return null;
      const net = finitePaper([record.netUsd, record.pnlUsd]);
      const id = String(record.id || '');
      const closedAtMs = timestampPaper(record.closedAt || record.closedSec || record.ts);
      const openedAtStoredMs = timestampPaper(record.openedAt || record.openedSec);
      const idTimestamp = id.match(/^(?:PB|PTG|TG)_[A-Z0-9]+_(\d{10,13})$/);
      const openedAtFromId = idTimestamp
        ? (idTimestamp[1].length >= 13 ? Number(idTimestamp[1]) : Number(idTimestamp[1]) * 1000)
        : 0;
      const openedAtMs = openedAtStoredMs || (Number.isFinite(openedAtFromId) ? openedAtFromId : 0);
      const partials = Array.isArray(record.partials) ? record.partials : [];
      return {
        id: id || (source + '_' + record.symbol + '_' + closedAtMs),
        source: source,
        sourceLabel: source === 'PAPER_RADAR' ? 'Paper Bot Radar' : 'Paper Terminal',
        sourcePipeline: String(record.sourcePipeline || (source === 'PAPER_RADAR' ? 'LOCAL_PAPERBOT' : 'PAPER_TERMINAL')),
        signalId: record.signalId ? String(record.signalId) : null,
        signalCycle: finitePaper([record.signalCycle]),
        signalScore: finitePaper([record.signalScore]),
        signalScoreRaw: finitePaper([record.signalScoreRaw]),
        signalScoreThreshold: finitePaper([record.signalScoreThreshold]),
        signalMlProb: finitePaper([record.signalMlProb]),
        signalNeuralVerdict: String(record.signalNeuralVerdict || ''),
        signalStats: record.signalStats && typeof record.signalStats === 'object' ? {
          totalExec: finitePaper([record.signalStats.totalExec]),
          winRate: finitePaper([record.signalStats.winRate]),
          oosNetPct: finitePaper([record.signalStats.oosNetPct]),
          netReturnPct: finitePaper([record.signalStats.netReturnPct])
        } : null,
        signalMetrics: record.signalMetrics && typeof record.signalMetrics === 'object' ? record.signalMetrics : null,
        signalAudit: record.signalAudit && typeof record.signalAudit === 'object' ? record.signalAudit : null,
        signalReasons: Array.isArray(record.signalReasons) ? record.signalReasons.slice(0, 12) : [],
        telegramMessageId: record.telegramEntryMessageId || record.telegramMessageId || null,
        symbol: String(record.symbol).toUpperCase(),
        side: String(record.side || 'LONG').toUpperCase(),
        tf: String(record.tf || '—'),
        strategy: String(record.strategyName || record.viaLabel || record.setupTag || 'Estratégia não registrada'),
        leverage: finitePaper([record.leverage]),
        entry: finitePaper([record.entry, record.entryPrice]),
        exit: finitePaper([record.exit, record.exitPrice]),
        initialStop: finitePaper([record.initialStop, record.stop, record.stopPrice]),
        finalStop: finitePaper([record.finalStop, record.activeStop, record.stop, record.stopPrice]),
        liq1: finitePaper([record.liq1, record.target1]),
        liq2: finitePaper([record.liq2]),
        target: finitePaper([record.target, record.target2, record.surfTarget]),
        qtyInitial: finitePaper([record.qtyInitial, record.initialQty, record.qty, record.quantity]),
        qtyClosed: finitePaper([record.qtyClosed, record.qty]),
        qtyRemaining: finitePaper([record.qtyRemaining], 0),
        notional: finitePaper([record.notionalInitial, record.notional]),
        margin: finitePaper([record.marginUsd, record.margin]),
        grossUsd: finitePaper([record.grossUsd]),
        feesUsd: finitePaper([record.feesUsd]),
        netUsd: net,
        netPct: finitePaper([record.netPct]),
        roePct: finitePaper([record.roePct, record.roe]),
        mfePct: finitePaper([record.maxWavePct, record.maxFavorablePct, record.mfePct]),
        maePct: finitePaper([record.maxAdversePct, record.maePct]),
        oiTrend: finitePaper([record.oiTrend]),
        partials: partials,
        partialCount: finitePaper([record.partialCount], partials.length),
        beLocked: Boolean(record.beLocked || record.hitLiq1 || record.partialTaken),
        hitLiq1: Boolean(record.hitLiq1 || record.partialTaken),
        hitLiq2: Boolean(record.hitLiq2),
        telegramEntryStatus: String(record.telegramEntryStatus || (source === 'PAPER_RADAR' ? 'untracked' : 'not_applicable')),
        reason: String(record.reason || record.exitReason || 'Fechamento sem motivo registrado'),
        openedAtMs: openedAtMs,
        closedAtMs: closedAtMs,
        openedAt: record.openedAt || record.openedSec || (openedAtMs || null),
        closedAt: record.closedAt || record.closedSec || null
      };
    }

    function getUnifiedPaperAccountSnapshot() {
      const terminalState = __eqDeps.state || {};
      const risk = terminalState.risk || {};
      const ptgApi = root.EncryptosPaperTelegram;
      let ptgState = null;
      let ptgConfig = {};
      try {
        if (ptgApi && typeof ptgApi.getState === 'function') ptgState = ptgApi.getState() || null;
        if (ptgApi && typeof ptgApi.getConfig === 'function') ptgConfig = ptgApi.getConfig() || {};
      } catch (_) {}

      const terminalEquity = finitePaper([risk.currentEquity], finitePaper([risk.startingEquity], 10000));
      const terminalStart = finitePaper([risk.startingEquity], terminalEquity);
      const telegramInitial = finitePaper([ptgState && ptgState.initialEquity, ptgConfig.capital], 1000);
      const telegramEquity = finitePaper([ptgState && ptgState.equity], telegramInitial);
      const telegramRealizedDelta = telegramEquity - telegramInitial;
      const equity = terminalEquity + telegramRealizedDelta;
      const terminalDailyPnl = terminalEquity - terminalStart;
      const todayKey = new Date().toISOString().slice(0, 10);
      const radarDayIsCurrent = !ptgState || !ptgState.dayKey || ptgState.dayKey === todayKey;
      const telegramDayStart = radarDayIsCurrent
        ? finitePaper([ptgState && ptgState.dayStartEquity], telegramInitial)
        : telegramEquity;
      const telegramDailyPnl = radarDayIsCurrent ? telegramEquity - telegramDayStart : 0;
      const dailyPnl = terminalDailyPnl + telegramDailyPnl;
      const dailyStartEquity = Math.max(1, terminalStart + (telegramDayStart - telegramInitial));
      const dailyPnlPct = (dailyPnl / dailyStartEquity) * 100;
      const tradesToday = finitePaper([risk.tradesToday], 0) + (radarDayIsCurrent ? finitePaper([ptgState && ptgState.tradesToday], 0) : 0);

      const terminalPositions = Array.isArray(terminalState.openPositions) ? terminalState.openPositions : [];
      const telegramPositions = Array.isArray(ptgState && ptgState.openPositions) ? ptgState.openPositions : [];
      const positions = [];
      const seenOpen = new Set();
      let unrealizedPnl = 0;

      terminalPositions.forEach(function (p) {
        if (!p || !p.symbol) return;
        const id = String(p.id || (p.symbol + '_' + p.entry));
        if (seenOpen.has(id)) return;
        seenOpen.add(id);
        const entry = finitePaper([p.entry, p.entryPrice]);
        const mark = finitePaper([
          terminalState.livePrices && terminalState.livePrices[p.symbol],
          p.lastPrice, p.currentPrice, entry
        ]);
        const qtyInitial = finitePaper([p.initialQty, p.qtyInitial, p.quantity, p.qty, p.remQty, p.qtyOpen]);
        const qtyRemaining = finitePaper([p.remQty, p.qtyOpen, p.remainingQty, qtyInitial]);
        const realizedUsd = finitePaper([p.realizedUsd, p.realizedPnlUsd], 0);
        const feeFrac = finitePaper([p.feeFrac, p.costFrac], 0.0015);
        const pnlReady = entry !== null && entry > 0 && mark !== null && mark > 0 &&
          qtyInitial !== null && qtyInitial > 0 && qtyRemaining !== null && qtyRemaining >= 0;
        const leg = pnlReady ? netPaperLeg(p.side, entry, mark, qtyRemaining, feeFrac) : null;
        const partials = Array.isArray(p.partials) ? p.partials : [];
        const closedQty = pnlReady ? Math.max(0, qtyInitial - qtyRemaining) : 0;
        const partialQty = partials.reduce((sum, part) => sum + (Number(part.qty) || 0), 0);
        const partialFees = partials.reduce((sum, part) => sum + (Number(part.feesUsd) || 0), 0);
        const missingPartialQty = Math.max(0, closedQty - partialQty);
        const partialReferencePrice = finitePaper([p.target1, p.originalTarget1, p.liq1], mark);
        const estimatedPartialFees = missingPartialQty > 0 ? (entry + partialReferencePrice) * missingPartialQty * (feeFrac / 2) : 0;
        const totalFees = leg ? partialFees + estimatedPartialFees + leg.fees : null;
        const totalPnl = leg ? realizedUsd + leg.gross - totalFees : null;
        const accountUnrealized = leg ? totalPnl : null;
        if (accountUnrealized !== null) unrealizedPnl += accountUnrealized;
        positions.push({
          id: id,
          source: 'PAPER_TERMINAL',
          sourceLabel: 'Paper Terminal',
          symbol: String(p.symbol).toUpperCase(),
          side: String(p.side || 'LONG').toUpperCase(),
          tf: String(p.tf || '—'),
          strategy: String(p.viaLabel || p.strategyName || 'Paper Terminal'),
          entry: entry,
          mark: mark,
          initialStop: finitePaper([p.initialStop, p.stopAtEntry, p.activeStop, p.stop, p.stopPrice]),
          stop: finitePaper([p.activeStop, p.stop, p.stopPrice]),
          liq1: finitePaper([p.target1, p.liq1]),
          liq2: finitePaper([p.target2, p.liq2]),
          target: finitePaper([p.target2, p.target, p.surfTarget, p.targetPrice]),
          qtyInitial: qtyInitial,
          qtyRemaining: qtyRemaining,
          leverage: finitePaper([p.leverage]),
          notional: finitePaper([p.notional, p.notionalInitial]),
          margin: finitePaper([p.marginUsd, p.margin]),
          realizedUsd: realizedUsd,
          feesUsd: totalFees,
          pnlUsd: totalPnl,
          grossUsd: leg ? realizedUsd + leg.gross : null,
          pnlReady: Boolean(leg),
          roePct: leg && finitePaper([p.marginUsd]) > 0 ? (totalPnl / Number(p.marginUsd)) * 100 : null,
          mfePct: finitePaper([p.maxFavorablePct, p.mfePct]),
          maePct: finitePaper([p.maxAdversePct, p.maePct]),
          partialCount: Math.max(Array.isArray(p.partials) ? p.partials.length : 0, Number(Boolean(p.hitLiq1 || p.partialTaken))),
          beLocked: Boolean(p.beLocked || p.hitLiq1 || p.partialTaken),
          telegramEntryStatus: 'not_applicable',
          openedAt: p.openedAt || p.ts || null
        });
      });

      telegramPositions.forEach(function (p) {
        if (!p || !p.symbol) return;
        const id = String(p.id || ('PTG_' + p.symbol + '_' + p.openedAt));
        if (seenOpen.has(id)) return;
        seenOpen.add(id);
        const entry = finitePaper([p.entry, p.entryPrice]);
        const mark = finitePaper([p.lastPrice, p.currentPrice, entry]);
        const qtyInitial = finitePaper([p.qtyInitial, p.initialQty]);
        const qtyRemaining = finitePaper([p.qtyOpen, p.remQty, p.remainingQty]);
        const realizedUsd = finitePaper([p.realizedUsd, p.realizedPnlUsd], 0);
        const feeFrac = 0.0015;
        const pnlReady = entry !== null && entry > 0 && mark !== null && mark > 0 &&
          qtyInitial !== null && qtyInitial > 0 && qtyRemaining !== null && qtyRemaining >= 0;
        const leg = pnlReady ? netPaperLeg(p.side, entry, mark, qtyRemaining, feeFrac) : null;
        const positionPnl = leg ? realizedUsd + leg.net : null;
        const accountUnrealized = leg ? leg.net : null;
        if (accountUnrealized !== null) unrealizedPnl += accountUnrealized;
        positions.push({
          id: id,
          source: 'PAPER_RADAR',
          sourceLabel: 'Paper Bot Radar',
          symbol: String(p.symbol).toUpperCase(),
          side: String(p.side || 'LONG').toUpperCase(),
          tf: String(p.tf || '—'),
          strategy: String(p.strategyName || p.viaLabel || 'Paper Bot Radar'),
          entry: entry,
          mark: mark,
          initialStop: finitePaper([p.initialStop, p.stopAtEntry, p.stop]),
          stop: finitePaper([p.stop, p.activeStop, p.stopPrice]),
          liq1: finitePaper([p.initialLiq1, p.liq1]),
          liq2: finitePaper([p.initialLiq2, p.liq2]),
          target: finitePaper([p.initialTarget, p.target, p.surfTarget]),
          qtyInitial: qtyInitial,
          qtyRemaining: qtyRemaining,
          leverage: finitePaper([p.leverage]),
          notional: finitePaper([p.notionalInitial, p.notional]),
          margin: finitePaper([p.marginUsd, p.margin]),
          realizedUsd: realizedUsd,
          feesUsd: finitePaper([p.feesUsd], 0) + (leg ? leg.fees : 0),
          pnlUsd: positionPnl,
          pnlReady: Boolean(leg),
          roePct: leg && finitePaper([p.marginUsd]) > 0 ? (positionPnl / Number(p.marginUsd)) * 100 : null,
          mfePct: finitePaper([p.maxFavorablePct, p.maxWavePct]),
          maePct: finitePaper([p.maxAdversePct]),
          partialCount: Math.max(Array.isArray(p.partials) ? p.partials.length : 0, Number(Boolean(p.hitLiq1)) + Number(Boolean(p.hitLiq2))),
          beLocked: Boolean(p.beLocked),
          telegramEntryStatus: String(p.telegramEntryStatus || 'untracked'),
          openedAt: p.openedAt || null
        });
      });

      const ptgJournal = Array.isArray(ptgState && ptgState.journal) ? ptgState.journal : [];
      const terminalJournal = Array.isArray(terminalState.journal) ? terminalState.journal : [];
      const seenClosed = new Set();
      const closedTrades = [];
      ptgJournal.forEach(function (j) {
        const normalized = normalizeClosedTrade(j, 'PAPER_RADAR');
        if (!normalized || seenClosed.has(normalized.id)) return;
        seenClosed.add(normalized.id);
        closedTrades.push(normalized);
      });
      terminalJournal.forEach(function (j) {
        const normalized = normalizeClosedTrade(j, 'PAPER_TERMINAL');
        if (!normalized || seenClosed.has(normalized.id)) return;
        seenClosed.add(normalized.id);
        closedTrades.push(normalized);
      });
      closedTrades.sort(function (a, b) { return b.closedAtMs - a.closedAtMs; });

      const known = closedTrades.filter(function (t) { return t.netUsd !== null; });
      const wins = known.filter(function (t) { return t.netUsd > 0.005; });
      const losses = known.filter(function (t) { return t.netUsd < -0.005; });
      const netClosed = known.reduce(function (sum, t) { return sum + t.netUsd; }, 0);
      const grossWins = wins.reduce(function (sum, t) { return sum + t.netUsd; }, 0);
      const grossLosses = Math.abs(losses.reduce(function (sum, t) { return sum + t.netUsd; }, 0));
      const profitFactor = grossLosses > 0 ? grossWins / grossLosses : (grossWins > 0 ? Infinity : 0);
      let consecutiveLosses = 0;
      let lastLossAt = 0;
      for (const trade of closedTrades) {
        if (trade.netUsd === null || Math.abs(trade.netUsd) <= 0.005) continue;
        if (trade.netUsd < 0) {
          consecutiveLosses += 1;
          if (!lastLossAt) lastLossAt = trade.closedAtMs || 0;
        } else {
          break;
        }
      }
      if (!closedTrades.length) {
        consecutiveLosses = Math.max(
          finitePaper([risk.consecutiveLosses], 0),
          radarDayIsCurrent ? finitePaper([ptgState && ptgState.consecutiveLosses], 0) : 0
        );
      }
      const fallbackPauseUntil = finitePaper([ptgState && ptgState.pauseUntilTs], 0);
      const pauseUntilTs = consecutiveLosses >= 2 && lastLossAt
        ? lastLossAt + 60 * 60000
        : fallbackPauseUntil;

      return {
        equity: equity,
        totalEquity: equity + unrealizedPnl,
        unrealizedPnl: unrealizedPnl,
        dailyPnl: dailyPnl,
        dailyPnlPct: dailyPnlPct,
        dailyStartEquity: dailyStartEquity,
        tradesToday: tradesToday,
        maxTradesPerDay: finitePaper([risk.maxTradesPerDay, ptgConfig.maxTradesShift], 3),
        consecutiveLosses: consecutiveLosses,
        pauseUntilTs: pauseUntilTs,
        maxConsecutiveLosses: finitePaper([risk.maxConsecutiveLosses], 2),
        openPositions: positions,
        closedTrades: closedTrades,
        closedCount: closedTrades.length,
        wins: wins.length,
        losses: losses.length,
        winRate: known.length ? (wins.length / known.length) * 100 : 0,
        netClosedUsd: netClosed,
        profitFactor: profitFactor,
        telegramRealizedDelta: telegramRealizedDelta,
        terminalEquity: terminalEquity,
        telegramEquity: telegramEquity
      };
    }

    root.getUnifiedPaperAccountSnapshot = getUnifiedPaperAccountSnapshot;

    function checkRiskGuards() {
      const account = getUnifiedPaperAccountSnapshot();
      const ddPct = Number(account.dailyPnlPct) || 0;
      if (ddPct <= -(__eqDeps.state.risk.maxDailyDrawdown * 100)) {
        return { ok: false, reason: 'DISJUNTOR DIÁRIO DA CONTA (-1,5%) ATIVADO!' };
      }
      if (account.tradesToday >= account.maxTradesPerDay) {
        return { ok: false, reason: 'LIMITE DE OPERAÇÕES DA CONTA ATINGIDO!' };
      }
      if (account.consecutiveLosses >= account.maxConsecutiveLosses && account.pauseUntilTs > Date.now()) {
        return { ok: false, reason: 'PAUSA OBRIGATÓRIA (STOPS CONSECUTIVOS)!' };
      }
      return { ok: true, reason: 'LIBERADO' };
    }

    function fillCalculator(o) {
      document.getElementById('calcSymbol').value = (0, __eqDeps.normSym)(o.symbol);
      document.getElementById('calcSide').value = o.side || 'LONG';
      document.getElementById('calcCapital').value = getUnifiedPaperAccountSnapshot().equity.toFixed(2);
      document.getElementById('calcEntry').value = (0, __eqDeps.fmtPrice)(o.entry);
      document.getElementById('calcStop').value = (0, __eqDeps.fmtPrice)(o.stop);
      document.getElementById('calcTarget1').value = (0, __eqDeps.fmtPrice)(o.liq1 || o.target1);
      document.getElementById('calcTarget2').value = (0, __eqDeps.fmtPrice)(o.target || o.target2);
      if (o.viaLabel) document.getElementById('calcViaLabel').value = o.viaLabel;
      window.recalcPosition();
    }

    function closePaperPosition(pos, exitPrice, reason) {
      const idx = __eqDeps.state.openPositions.findIndex((p) => p.id === pos.id);
      if (idx === -1) return;
      const entry = finitePaper([pos.entry, pos.entryPrice]);
      const exit = Number(exitPrice);
      const remQty = finitePaper([pos.remQty, pos.qtyOpen, pos.remainingQty], 0);
      const initialQty = finitePaper([pos.initialQty, pos.qtyInitial, pos.quantity, remQty]);
      const realizedUsd = finitePaper([pos.realizedUsd, pos.realizedPnlUsd], 0);
      if (entry === null || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0 ||
          initialQty === null || initialQty <= 0 || remQty < 0 || initialQty < remQty) {
        (0, __eqDeps.showToast)('⚠️ Posição com preço/quantidade incompletos. Mantida aberta para evitar PnL falso.', 'warn');
        return;
      }

      const dir = String(pos.side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
      const feeFrac = finitePaper([pos.feeFrac, pos.costFrac], 0.0015);
      const partials = Array.isArray(pos.partials) ? pos.partials : [];
      const closedQty = Math.max(0, initialQty - remQty);
      const recordedPartialQty = partials.reduce((sum, part) => sum + (Number(part.qty) || 0), 0);
      const recordedPartialFees = partials.reduce((sum, part) => sum + (Number(part.feesUsd) || 0), 0);
      const missingPartialQty = Math.max(0, closedQty - recordedPartialQty);
      const partialReferencePrice = finitePaper([pos.target1, pos.originalTarget1, pos.liq1], exit);
      const estimatedPartialFees = missingPartialQty > 0
        ? (entry + partialReferencePrice) * missingPartialQty * (feeFrac / 2)
        : 0;
      const remainingLeg = netPaperLeg(pos.side, entry, exit, remQty, feeFrac);
      const grossUsd = Number((realizedUsd + remainingLeg.gross).toFixed(2));
      const feesUsd = Number((recordedPartialFees + estimatedPartialFees + remainingLeg.fees).toFixed(2));
      const netUsd = Number((grossUsd - feesUsd).toFixed(2));
      const openedAt = pos.openedAt || pos.ts || null;
      const openedAtMs = timestampPaper(openedAt);
      const closedAt = new Date().toISOString();

      __eqDeps.state.openPositions.splice(idx, 1);
      __eqDeps.state.risk.currentEquity = Number((__eqDeps.state.risk.currentEquity + netUsd).toFixed(2));
      if (netUsd < 0) __eqDeps.state.risk.consecutiveLosses += 1;
      else __eqDeps.state.risk.consecutiveLosses = 0;

      __eqDeps.state.journal.unshift({
        id: pos.id,
        source: 'PAPER_TERMINAL',
        openedAt: openedAt,
        openedSec: openedAtMs ? Math.floor(openedAtMs / 1000) : null,
        closedAt: closedAt,
        symbol: pos.symbol,
        side: pos.side,
        tf: pos.tf || '—',
        leverage: pos.leverage || null,
        viaLabel: pos.viaLabel || pos.strategyName || 'Paper Terminal',
        strategyName: pos.strategyName || pos.viaLabel || 'Paper Terminal',
        entry: entry,
        exitPrice: exit,
        initialStop: pos.initialStop || pos.stopAtEntry || pos.activeStop || pos.stop || null,
        finalStop: pos.activeStop || pos.stop || null,
        target1: pos.target1 || pos.liq1 || null,
        liq1: pos.target1 || pos.liq1 || null,
        target2: pos.target2 || pos.target || null,
        liq2: pos.liq2 || null,
        target: pos.target2 || pos.target || null,
        qty: initialQty,
        qtyInitial: initialQty,
        qtyClosed: initialQty,
        qtyRemaining: 0,
        partials: partials.slice(),
        partialCount: partials.length || (pos.hitLiq1 ? 1 : 0),
        initialQty: initialQty,
        maxFavorablePct: finitePaper([pos.maxFavorablePct, pos.mfePct]),
        maxAdversePct: finitePaper([pos.maxAdversePct, pos.maePct]),
        notionalInitial: pos.notional || pos.notionalInitial || (entry * initialQty),
        marginUsd: pos.marginUsd || pos.margin || null,
        grossUsd: Number(grossUsd.toFixed(2)),
        feesUsd: Number(feesUsd.toFixed(2)),
        hitLiq1: Boolean(pos.hitLiq1 || pos.partialTaken),
        hitLiq2: Boolean(pos.hitLiq2),
        partials: Array.isArray(pos.partials) ? pos.partials.slice() : [],
        partialCount: Array.isArray(pos.partials) ? pos.partials.length : (pos.hitLiq1 ? 1 : 0),
        beLocked: Boolean(pos.beLocked || pos.hitLiq1),
        maxFavorablePct: finitePaper([pos.maxFavorablePct, pos.mfePct]),
        maxAdversePct: finitePaper([pos.maxAdversePct, pos.maePct]),
        reason: reason,
        netUsd: netUsd,
        roePct: Number.isFinite(Number(pos.marginUsd || pos.margin)) && Number(pos.marginUsd || pos.margin) > 0
          ? Number((netUsd / Number(pos.marginUsd || pos.margin) * 100).toFixed(2))
          : null,
        telegramEntryStatus: 'not_applicable'
      });

      (0, __eqDeps.saveRiskState)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-closed', { detail: { source: 'PAPER_TERMINAL', trade: __eqDeps.state.journal[0] } }));
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', { detail: { source: 'PAPER_TERMINAL', symbol: pos.symbol } }));
      }
      (0, __eqDeps.showToast)('🏁 ' + pos.symbol + ' encerrado (' + reason + '): ' + (netUsd >= 0 ? '+' : '') + '
    }

    function renderTradeDetails(t) {
      const fields = [
        ['Origem / pipeline', t.sourceLabel + ' / ' + t.sourcePipeline],
        ['Estratégia', t.strategy],
        ['Signal ID', t.signalId || '—'],
        ['Ciclo / Score', (t.signalCycle === null ? '—' : t.signalCycle) + ' / ' + (t.signalScore === null ? '—' : t.signalScore) + (t.signalScoreThreshold === null ? '' : ' (mín. ' + t.signalScoreThreshold + ')')],
        ['OOS / trades / win rate backtest', t.signalStats ? (t.signalStats.oosNetPct === null ? '—' : pctPaper(t.signalStats.oosNetPct)) + ' / ' + (t.signalStats.totalExec === null ? '—' : t.signalStats.totalExec) + ' / ' + (t.signalStats.winRate === null ? '—' : pctPaper(t.signalStats.winRate)) : '—'],
        ['ML / veredito neural', (t.signalMlProb === null ? '—' : pctPaper(t.signalMlProb)) + ' / ' + (t.signalNeuralVerdict || '—')],
        ['OI / RSI / TPS', t.signalMetrics ? [t.signalMetrics.oiTrend, t.signalMetrics.rsi, t.signalMetrics.tpsJumpRatio].map(function (v) { return v === null || v === undefined ? '—' : String(v); }).join(' / ') : '—'],
        ['Timeframe / Alavancagem', t.tf + ' / ' + (t.leverage === null ? '—' : t.leverage + 'x')],
        ['Stop inicial / final', moneyPaper(t.initialStop) + ' / ' + moneyPaper(t.finalStop)],
        ['Liq 1 / Liq 2', moneyPaper(t.liq1) + ' / ' + moneyPaper(t.liq2)],
        ['Surf', moneyPaper(t.target)],
        ['Quantidade inicial / fechada', t.qtyInitial === null ? '—' : t.qtyInitial + ' / ' + (t.qtyClosed === null ? '—' : t.qtyClosed)],
        ['Notional / margem', moneyPaper(t.notional) + ' / ' + moneyPaper(t.margin)],
        ['Gross / taxas', moneyPaper(t.grossUsd) + ' / ' + moneyPaper(t.feesUsd)],
        ['MFE / MAE', pctPaper(t.mfePct) + ' / ' + pctPaper(t.maePct)],
        ['Parciais / break-even', String(t.partialCount) + ' / ' + (t.beLocked ? 'Sim' : 'Não')],
        ['Telegram', t.telegramEntryStatus + (t.telegramMessageId ? ' · msg ' + t.telegramMessageId : '')],
        ['Motivo', t.reason],
        ['Razões do sinal', t.signalReasons.length ? t.signalReasons.join(' · ') : '—'],
        ['Aberta em', t.openedAt ? new Date(t.openedAtMs).toLocaleString() : '—'],
        ['Fechada em', t.closedAtMs ? new Date(t.closedAtMs).toLocaleString() : '—']
      ];
      return fields.map(function (field) {
        return '<div class="flex justify-between gap-3 border-b border-terminal-800/60 py-1"><span class="text-[#8a8a95]">' +
          escapePaperHtml(field[0]) + '</span><strong class="text-right text-[#e4e4e7]">' + escapePaperHtml(field[1]) + '</strong></div>';
      }).join('');
    }

    function renderRiskAndPaperBot() {
      const account = getUnifiedPaperAccountSnapshot();
      const pnlEl = document.getElementById('riskDailyPnlDisplay');
      const pnlPct = account.dailyPnlPct;
      document.getElementById('navOpenPosCount').textContent = String(account.openPositions.length);
      document.getElementById('riskEquityDisplay').textContent = moneyPaper(account.equity);
      const calcCapitalInput = document.getElementById('calcCapital');
      if (calcCapitalInput && document.activeElement !== calcCapitalInput) {
        calcCapitalInput.value = Number(account.equity).toFixed(2);
      }
      if (pnlEl) {
        pnlEl.textContent = 'PnL Conta Consolidada: ' + (account.dailyPnl >= 0 ? '+' : '-') +
          moneyPaper(Math.abs(account.dailyPnl)) + ' (' + (pnlPct >= 0 ? '+' : '') + pnlPct.toFixed(2) + '%)';
        pnlEl.className = 'text-[11px] font-semibold ' + (0, __eqDeps.signedToneText)(pnlPct, 2.0, 0.05, -0.05, -1.0);
      }
      const ddEl = document.getElementById('riskDrawdownStatus');
      const guard = checkRiskGuards();
      ddEl.textContent = guard.ok ? 'LIBERADO' : guard.reason;
      ddEl.className = 'text-xs sm:text-sm font-bold mt-1 ' + (guard.ok ? 'sem-good' : 'sem-bad');
      document.getElementById('riskTradesCountDisplay').textContent =
        account.tradesToday + ' / ' + account.maxTradesPerDay;
      document.getElementById('riskConsecLossDisplay').textContent =
        'Stops seguidos: ' + account.consecutiveLosses + ' / ' + account.maxConsecutiveLosses;

      const posBox = document.getElementById('openPositionsContainer');
      if (posBox) {
        posBox.innerHTML = account.openPositions.length ? account.openPositions.map(function (p) {
          const pnl = p.pnlReady ? ((p.pnlUsd >= 0 ? '+' : '-') + moneyPaper(Math.abs(p.pnlUsd))) : 'PnL indisponível';
          const roe = p.pnlReady && p.margin > 0 ? pctPaper((p.pnlUsd / p.margin) * 100) : '—';
          const closeButton = '<button type="button" data-paper-account-close="' + escapePaperHtml(p.id) +
            '" data-paper-account-source="' + p.source + '" class="px-2.5 py-1 rounded-lg badge-bad text-[10px] font-bold">Fechar</button>';
          return '<div class="bg-terminal-950 border ' + (p.beLocked ? 'border-[#22c55e]/50' : 'border-terminal-800') +
            ' rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">' +
            '<div class="min-w-0"><div class="flex items-center gap-2 flex-wrap">' +
              '<strong class="text-white">' + escapePaperHtml(p.symbol) + '</strong>' +
              '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold ' + (p.side === 'LONG' ? 'badge-good' : 'badge-bad') + '">' + p.side + '</span>' +
              '<span class="px-1.5 py-0.5 rounded border border-terminal-700 text-[9px] text-[#a1a1aa]">' + p.sourceLabel + '</span>' +
              (p.leverage ? '<span class="text-[#a1a1aa]">' + p.leverage + 'x · ' + escapePaperHtml(p.tf) + '</span>' : '') +
              (p.beLocked ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold badge-great">🛡️ BE ATIVO</span>' : '') +
            '</div>' +
            '<div class="text-[10px] text-[#8a8a95] mt-1">Ent:' + moneyPaper(p.entry, 5) +
              ' · Live:' + moneyPaper(p.mark, 5) +
              ' · Stop:' + moneyPaper(p.stop, 5) +
              ' · Liq1:' + moneyPaper(p.liq1, 5) +
              ' · Surf:' + moneyPaper(p.target, 5) + '</div>' +
            '<div class="text-[10px] text-[#8a8a95] mt-0.5">Qtd:' + (p.qtyRemaining === null ? '—' : p.qtyRemaining) +
              ' · MFE:' + pctPaper(p.mfePct) + ' · MAE:' + pctPaper(p.maePct) +
              ' · Parciais:' + p.partialCount + '</div></div>' +
            '<div class="flex items-center gap-2 tabular-nums"><div class="text-right"><strong class="' +
              (p.pnlReady ? (0, __eqDeps.signedToneText)(p.pnlUsd, 80, 1, -1, -40) : 'text-[#8a8a95]') + '">' + pnl +
              '</strong><div class="text-[9px] text-[#8a8a95]">ROE ' + roe + '</div></div>' + closeButton + '</div></div>';
        }).join('') : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3 border border-terminal-800">Nenhuma posição aberta nos ledgers da conta.</div>';
      }

      const closed = account.closedTrades;
      const filter = __eqDeps.state.paperJournalFilter || 'all';
      const filtered = closed.filter(function (t) {
        return filter === 'all' || (filter === 'radar' && t.source === 'PAPER_RADAR') ||
          (filter === 'terminal' && t.source === 'PAPER_TERMINAL');
      });
      const pageSize = 8;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      __eqDeps.state.paperJournalPage = Math.max(0, Math.min(Number(__eqDeps.state.paperJournalPage) || 0, totalPages - 1));
      const pageStart = __eqDeps.state.paperJournalPage * pageSize;
      const pageTrades = filtered.slice(pageStart, pageStart + pageSize);
      const pageFrom = filtered.length ? pageStart + 1 : 0;
      const pageTo = Math.min(filtered.length, pageStart + pageSize);
      const netLabel = account.netClosedUsd >= 0 ? '+' + moneyPaper(account.netClosedUsd) : '-' + moneyPaper(Math.abs(account.netClosedUsd));
      const summary = '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Conta consolidada</div><strong class="text-sm text-white">' + moneyPaper(account.equity) + '</strong><div class="text-[9px] text-[#8a8a95]">Patrimônio + aberto: ' + moneyPaper(account.totalEquity) + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Fechadas / abertas</div><strong class="text-sm text-white">' + account.closedCount + ' / ' + account.openPositions.length + '</strong><div class="text-[9px] text-[#8a8a95]">Flutuante: ' + (account.unrealizedPnl >= 0 ? '+' : '-') + moneyPaper(Math.abs(account.unrealizedPnl)) + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Win rate</div><strong class="text-sm text-white">' + account.winRate.toFixed(1) + '%</strong><div class="text-[9px] text-[#8a8a95]">' + account.wins + ' ganhos · ' + account.losses + ' perdas</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">PnL fechado</div><strong class="text-sm ' + (account.netClosedUsd >= 0 ? 'sem-good' : 'sem-bad') + '">' + netLabel + '</strong><div class="text-[9px] text-[#8a8a95]">Profit factor: ' + (Number.isFinite(account.profitFactor) ? account.profitFactor.toFixed(2) : '∞') + '</div></div>' +
      '</div>';

      const controls = '<div class="flex flex-wrap items-center justify-between gap-2 mb-2 text-[10px]">' +
        '<select id="eq-paper-journal-filter" class="px-2 py-1.5 rounded-lg bg-terminal-950 border border-terminal-700 text-[#e4e4e7]">' +
          '<option value="all" ' + (filter === 'all' ? 'selected' : '') + '>Todas as origens (' + closed.length + ')</option>' +
          '<option value="radar" ' + (filter === 'radar' ? 'selected' : '') + '>Paper Bot Radar (' + closed.filter(function (t) { return t.source === 'PAPER_RADAR'; }).length + ')</option>' +
          '<option value="terminal" ' + (filter === 'terminal' ? 'selected' : '') + '>Paper Terminal (' + closed.filter(function (t) { return t.source === 'PAPER_TERMINAL'; }).length + ')</option>' +
        '</select>' +
        '<div class="flex items-center gap-2"><span class="text-[#8a8a95]">Página ' + ( __eqDeps.state.paperJournalPage + 1) + '/' + totalPages + ' · ' + pageFrom + '–' + pageTo + ' de ' + filtered.length + '</span>' +
          '<button id="eq-paper-journal-prev" type="button" ' + (__eqDeps.state.paperJournalPage <= 0 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">‹</button>' +
          '<button id="eq-paper-journal-next" type="button" ' + (__eqDeps.state.paperJournalPage >= totalPages - 1 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">›</button></div>' +
      '</div>';

      const rows = pageTrades.map(function (t) {
        const pnl = t.netUsd === null ? '—' : ((t.netUsd >= 0 ? '+' : '-') + moneyPaper(Math.abs(t.netUsd)));
        const roe = t.roePct === null ? '—' : pctPaper(t.roePct);
        const mfe = t.mfePct === null ? '—' : pctPaper(t.mfePct);
        const mae = t.maePct === null ? '—' : pctPaper(t.maePct);
        const when = t.closedAtMs ? new Date(t.closedAtMs).toLocaleString() : '—';
        const detail = renderTradeDetails(t);
        return '<tr data-paper-trade-id="' + escapePaperHtml(t.id) + '" class="border-b border-terminal-800/60">' +
          '<td class="py-2 px-2 whitespace-nowrap text-[#a1a1aa]">' + escapePaperHtml(when) + '</td>' +
          '<td class="py-2 px-2"><strong class="text-white">' + escapePaperHtml(t.symbol) + '</strong><div class="text-[9px] text-[#8a8a95]">' + t.sourceLabel + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap">$' + (t.entry === null ? '—' : (0, __eqDeps.fmtPrice)(t.entry)) + ' → $' + (t.exit === null ? '—' : (0, __eqDeps.fmtPrice)(t.exit)) + '</td>' +
          '<td class="py-2 px-2 min-w-[150px]"><span class="' + (t.side === 'LONG' ? 'sem-good' : 'sem-bad') + '">' + t.side + '</span><div class="text-[9px] text-[#a1a1aa]">' + escapePaperHtml(t.strategy) + ' · ' + escapePaperHtml(t.tf) + '</div><div class="text-[9px] text-[#8a8a95]">' + escapePaperHtml(t.reason) + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap"><div>MFE ' + mfe + '</div><div class="text-[9px] text-[#8a8a95]">MAE ' + mae + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap">' + roe + '</td>' +
          '<td class="py-2 px-2 text-right whitespace-nowrap font-bold ' + (t.netUsd !== null && t.netUsd >= 0 ? 'sem-good' : 'sem-bad') + '">' + pnl + '</td>' +
          '<td class="py-2 px-2"><details class="text-[10px]"><summary class="cursor-pointer text-[#a1a1aa]">Detalhes</summary><div class="min-w-[240px] py-2">' + detail + '</div></details></td>' +
        '</tr>';
      }).join('');

      const jBox = document.getElementById('journalTableWrap');
      if (jBox) {
        const expandedTradeIds = new Set(Array.from(jBox.querySelectorAll('tr[data-paper-trade-id] details[open]'))
          .map(function (details) { return details.closest('tr')?.getAttribute('data-paper-trade-id'); }).filter(Boolean));
        jBox.innerHTML = summary + controls + (pageTrades.length
          ? '<table class="w-full min-w-[780px] text-left font-mono text-[10px] border-collapse"><thead><tr class="border-b border-terminal-800 text-[#8a8a95]"><th class="py-2 px-2">Fechado em</th><th class="py-2 px-2">Ativo / origem</th><th class="py-2 px-2">Entrada → Saída</th><th class="py-2 px-2">Lado / Setup</th><th class="py-2 px-2">MFE / MAE</th><th class="py-2 px-2">ROE</th><th class="py-2 px-2 text-right">PnL líquido</th><th class="py-2 px-2">Dados</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3">Nenhuma operação encerrada para este filtro.</div>');
        jBox.querySelectorAll('tr[data-paper-trade-id]').forEach(function (row) {
          if (!expandedTradeIds.has(row.getAttribute('data-paper-trade-id'))) return;
          const details = row.querySelector('details');
          if (details) details.open = true;
        });
      }
      const filterEl = document.getElementById('eq-paper-journal-filter');
      if (filterEl) filterEl.onchange = function () { __eqDeps.state.paperJournalFilter = filterEl.value || 'all'; __eqDeps.state.paperJournalPage = 0; renderRiskAndPaperBot(); };
      const prev = document.getElementById('eq-paper-journal-prev');
      if (prev) prev.onclick = function () { __eqDeps.state.paperJournalPage = Math.max(0, __eqDeps.state.paperJournalPage - 1); renderRiskAndPaperBot(); };
      const next = document.getElementById('eq-paper-journal-next');
      if (next) next.onclick = function () { __eqDeps.state.paperJournalPage += 1; renderRiskAndPaperBot(); };

      document.querySelectorAll('[data-paper-account-close]').forEach(function (button) {
        button.onclick = function () {
          const id = button.getAttribute('data-paper-account-close');
          const source = button.getAttribute('data-paper-account-source');
          if (source === 'PAPER_RADAR') {
            const api = root.EncryptosPaperTelegram;
            const runtime = api && typeof api.getState === 'function' ? api.getState() : null;
            const pos = runtime && Array.isArray(runtime.openPositions) ? runtime.openPositions.find(function (p) { return String(p.id) === String(id); }) : null;
            if (!pos || !api || typeof api.closePaperPosition !== 'function') {
              (0, __eqDeps.showToast)('Posição do Paper Bot Radar não encontrada; nenhuma alteração foi feita.', 'warn');
              return;
            }
            api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
          } else {
            if (typeof window.closePaperPositionManual === 'function') window.closePaperPositionManual(id);
          }
        };
      });
      if (typeof window.recalcPosition === 'function') window.recalcPosition();
    }

    function syncGlobalMasterStrategyBanner() {
      const banner = document.getElementById('globalStrategyBanner');
      const nameEl = document.getElementById('globalStrategyName');
      const metaEl = document.getElementById('globalStrategyMeta');
      if (!banner || !nameEl) return;
      const master = window.EncryptosBacktestEngine && typeof window.EncryptosBacktestEngine.getGlobalPanelStrategy === 'function'
        ? window.EncryptosBacktestEngine.getGlobalPanelStrategy()
        : null;
      if (master) {
        banner.classList.remove('hidden');
        nameEl.textContent = master.name;
        if (metaEl) metaEl.textContent = (master.originSymbol ? 'Origem: ' + master.originSymbol + ' • ' : '') +
          'Surf: ' + master.riskPid + ' • Ativa no Loop & Lote';
      } else {
        banner.classList.add('hidden');
      }
    }

    root.exportUnifiedPaperAccountCsv = function () {
      const account = getUnifiedPaperAccountSnapshot();
      const headers = ['ID', 'Origem', 'Pipeline', 'Signal ID', 'Ciclo Sinal', 'Score Sinal', 'Score Mínimo', 'ML %', 'OOS Net %', 'Backtest Trades', 'Backtest Win Rate %', 'Neural Verdict', 'Data abertura', 'Data fechamento', 'Ativo', 'TF', 'Lado', 'Alavancagem', 'Setup', 'Entrada', 'Saída', 'Stop inicial', 'Stop final', 'Liq1', 'Liq2', 'Surf', 'Qtd', 'Notional', 'Margem', 'Gross USD', 'Taxas USD', 'Net USD', 'ROE %', 'MFE %', 'MAE %', 'Parciais', 'Motivo', 'Telegram', 'Telegram Message ID', 'OI Trend', 'RSI', 'TPS Ratio'];
      const csv = function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; };
      const lines = account.closedTrades.map(function (t) {
        return [
          t.id, t.sourceLabel, t.sourcePipeline, t.signalId, t.signalCycle, t.signalScore, t.signalScoreThreshold,
          t.signalMlProb, t.signalStats?.oosNetPct, t.signalStats?.totalExec, t.signalStats?.winRate,
          t.signalNeuralVerdict, t.openedAt, t.closedAt, t.symbol, t.tf, t.side, t.leverage, t.strategy,
          t.entry, t.exit, t.initialStop, t.finalStop, t.liq1, t.liq2, t.target, t.qtyInitial,
          t.notional, t.margin, t.grossUsd, t.feesUsd, t.netUsd, t.roePct, t.mfePct, t.maePct,
          t.partialCount, t.reason, t.telegramEntryStatus, t.telegramMessageId,
          t.signalMetrics?.oiTrend, t.signalMetrics?.rsi, t.signalMetrics?.tpsJumpRatio
        ].map(csv).join(',');
      });
      const blob = new Blob(['\uFEFF' + [headers.map(csv).join(',')].concat(lines).join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'encryptos_conta_paper_consolidada_' + Date.now() + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
      (0, __eqDeps.showToast)('Diário unificado exportado em CSV.', 'success');
    };

    root.getUnifiedPaperAccountSnapshot = getUnifiedPaperAccountSnapshot;
    root.closeUnifiedPaperPosition = function (id, source) {
      if (source === 'PAPER_RADAR') {
        const api = root.EncryptosPaperTelegram;
        const runtime = api && typeof api.getState === 'function' ? api.getState() : null;
        const pos = runtime && Array.isArray(runtime.openPositions) ? runtime.openPositions.find(function (p) { return String(p.id) === String(id); }) : null;
        if (pos && api && typeof api.closePaperPosition === 'function') return api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
        return null;
      }
      const pos = __eqDeps.state.openPositions.find(function (p) { return String(p.id) === String(id); });
      if (pos) return closePaperPosition(pos, __eqDeps.state.livePrices[pos.symbol] || pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
      return null;
    };

    if (typeof root.addEventListener === 'function') {
      ['eq5:paperbot-opened', 'eq5:paperbot-closed', 'eq5:paperbot-account-updated'].forEach(function (eventName) {
        root.addEventListener(eventName, function () {
          if (__eqDeps.state.activeTab === 'risk') renderRiskAndPaperBot();
        });
      });
    }

    return {
      checkRiskGuards, fillCalculator, closePaperPosition, renderRiskAndPaperBot,
      syncGlobalMasterStrategyBanner, getUnifiedPaperAccountSnapshot
    };
  };
})(window);
 + netUsd.toFixed(2), netUsd >= 0 ? 'success' : 'warn');
    }

    function renderTradeDetails(t) {
      const fields = [
        ['Origem / pipeline', t.sourceLabel + ' / ' + t.sourcePipeline],
        ['Estratégia', t.strategy],
        ['Signal ID', t.signalId || '—'],
        ['Ciclo / Score', (t.signalCycle === null ? '—' : t.signalCycle) + ' / ' + (t.signalScore === null ? '—' : t.signalScore) + (t.signalScoreThreshold === null ? '' : ' (mín. ' + t.signalScoreThreshold + ')')],
        ['OOS / trades / win rate backtest', t.signalStats ? (t.signalStats.oosNetPct === null ? '—' : pctPaper(t.signalStats.oosNetPct)) + ' / ' + (t.signalStats.totalExec === null ? '—' : t.signalStats.totalExec) + ' / ' + (t.signalStats.winRate === null ? '—' : pctPaper(t.signalStats.winRate)) : '—'],
        ['ML / veredito neural', (t.signalMlProb === null ? '—' : pctPaper(t.signalMlProb)) + ' / ' + (t.signalNeuralVerdict || '—')],
        ['OI / RSI / TPS', t.signalMetrics ? [t.signalMetrics.oiTrend, t.signalMetrics.rsi, t.signalMetrics.tpsJumpRatio].map(function (v) { return v === null || v === undefined ? '—' : String(v); }).join(' / ') : '—'],
        ['Timeframe / Alavancagem', t.tf + ' / ' + (t.leverage === null ? '—' : t.leverage + 'x')],
        ['Stop inicial / final', moneyPaper(t.initialStop) + ' / ' + moneyPaper(t.finalStop)],
        ['Liq 1 / Liq 2', moneyPaper(t.liq1) + ' / ' + moneyPaper(t.liq2)],
        ['Surf', moneyPaper(t.target)],
        ['Quantidade inicial / fechada', t.qtyInitial === null ? '—' : t.qtyInitial + ' / ' + (t.qtyClosed === null ? '—' : t.qtyClosed)],
        ['Notional / margem', moneyPaper(t.notional) + ' / ' + moneyPaper(t.margin)],
        ['Gross / taxas', moneyPaper(t.grossUsd) + ' / ' + moneyPaper(t.feesUsd)],
        ['MFE / MAE', pctPaper(t.mfePct) + ' / ' + pctPaper(t.maePct)],
        ['Parciais / break-even', String(t.partialCount) + ' / ' + (t.beLocked ? 'Sim' : 'Não')],
        ['Telegram', t.telegramEntryStatus + (t.telegramMessageId ? ' · msg ' + t.telegramMessageId : '')],
        ['Motivo', t.reason],
        ['Razões do sinal', t.signalReasons.length ? t.signalReasons.join(' · ') : '—'],
        ['Aberta em', t.openedAt ? new Date(t.openedAtMs).toLocaleString() : '—'],
        ['Fechada em', t.closedAtMs ? new Date(t.closedAtMs).toLocaleString() : '—']
      ];
      return fields.map(function (field) {
        return '<div class="flex justify-between gap-3 border-b border-terminal-800/60 py-1"><span class="text-[#8a8a95]">' +
          escapePaperHtml(field[0]) + '</span><strong class="text-right text-[#e4e4e7]">' + escapePaperHtml(field[1]) + '</strong></div>';
      }).join('');
    }

    function renderRiskAndPaperBot() {
      const account = getUnifiedPaperAccountSnapshot();
      const pnlEl = document.getElementById('riskDailyPnlDisplay');
      const pnlPct = account.dailyPnlPct;
      document.getElementById('navOpenPosCount').textContent = String(account.openPositions.length);
      document.getElementById('riskEquityDisplay').textContent = moneyPaper(account.equity);
      const calcCapitalInput = document.getElementById('calcCapital');
      if (calcCapitalInput && document.activeElement !== calcCapitalInput) {
        calcCapitalInput.value = Number(account.equity).toFixed(2);
      }
      if (pnlEl) {
        pnlEl.textContent = 'PnL Conta Consolidada: ' + (account.dailyPnl >= 0 ? '+' : '-') +
          moneyPaper(Math.abs(account.dailyPnl)) + ' (' + (pnlPct >= 0 ? '+' : '') + pnlPct.toFixed(2) + '%)';
        pnlEl.className = 'text-[11px] font-semibold ' + (0, __eqDeps.signedToneText)(pnlPct, 2.0, 0.05, -0.05, -1.0);
      }
      const ddEl = document.getElementById('riskDrawdownStatus');
      const guard = checkRiskGuards();
      ddEl.textContent = guard.ok ? 'LIBERADO' : guard.reason;
      ddEl.className = 'text-xs sm:text-sm font-bold mt-1 ' + (guard.ok ? 'sem-good' : 'sem-bad');
      document.getElementById('riskTradesCountDisplay').textContent =
        account.tradesToday + ' / ' + account.maxTradesPerDay;
      document.getElementById('riskConsecLossDisplay').textContent =
        'Stops seguidos: ' + account.consecutiveLosses + ' / ' + account.maxConsecutiveLosses;

      const posBox = document.getElementById('openPositionsContainer');
      if (posBox) {
        posBox.innerHTML = account.openPositions.length ? account.openPositions.map(function (p) {
          const pnl = p.pnlReady ? ((p.pnlUsd >= 0 ? '+' : '-') + moneyPaper(Math.abs(p.pnlUsd))) : 'PnL indisponível';
          const roe = p.pnlReady && p.margin > 0 ? pctPaper((p.pnlUsd / p.margin) * 100) : '—';
          const closeButton = '<button type="button" data-paper-account-close="' + escapePaperHtml(p.id) +
            '" data-paper-account-source="' + p.source + '" class="px-2.5 py-1 rounded-lg badge-bad text-[10px] font-bold">Fechar</button>';
          return '<div class="bg-terminal-950 border ' + (p.beLocked ? 'border-[#22c55e]/50' : 'border-terminal-800') +
            ' rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">' +
            '<div class="min-w-0"><div class="flex items-center gap-2 flex-wrap">' +
              '<strong class="text-white">' + escapePaperHtml(p.symbol) + '</strong>' +
              '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold ' + (p.side === 'LONG' ? 'badge-good' : 'badge-bad') + '">' + p.side + '</span>' +
              '<span class="px-1.5 py-0.5 rounded border border-terminal-700 text-[9px] text-[#a1a1aa]">' + p.sourceLabel + '</span>' +
              (p.leverage ? '<span class="text-[#a1a1aa]">' + p.leverage + 'x · ' + escapePaperHtml(p.tf) + '</span>' : '') +
              (p.beLocked ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold badge-great">🛡️ BE ATIVO</span>' : '') +
            '</div>' +
            '<div class="text-[10px] text-[#8a8a95] mt-1">Ent:' + moneyPaper(p.entry, 5) +
              ' · Live:' + moneyPaper(p.mark, 5) +
              ' · Stop:' + moneyPaper(p.stop, 5) +
              ' · Liq1:' + moneyPaper(p.liq1, 5) +
              ' · Surf:' + moneyPaper(p.target, 5) + '</div>' +
            '<div class="text-[10px] text-[#8a8a95] mt-0.5">Qtd:' + (p.qtyRemaining === null ? '—' : p.qtyRemaining) +
              ' · MFE:' + pctPaper(p.mfePct) + ' · MAE:' + pctPaper(p.maePct) +
              ' · Parciais:' + p.partialCount + '</div></div>' +
            '<div class="flex items-center gap-2 tabular-nums"><div class="text-right"><strong class="' +
              (p.pnlReady ? (0, __eqDeps.signedToneText)(p.pnlUsd, 80, 1, -1, -40) : 'text-[#8a8a95]') + '">' + pnl +
              '</strong><div class="text-[9px] text-[#8a8a95]">ROE ' + roe + '</div></div>' + closeButton + '</div></div>';
        }).join('') : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3 border border-terminal-800">Nenhuma posição aberta nos ledgers da conta.</div>';
      }

      const closed = account.closedTrades;
      const filter = __eqDeps.state.paperJournalFilter || 'all';
      const filtered = closed.filter(function (t) {
        return filter === 'all' || (filter === 'radar' && t.source === 'PAPER_RADAR') ||
          (filter === 'terminal' && t.source === 'PAPER_TERMINAL');
      });
      const pageSize = 8;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      __eqDeps.state.paperJournalPage = Math.max(0, Math.min(Number(__eqDeps.state.paperJournalPage) || 0, totalPages - 1));
      const pageStart = __eqDeps.state.paperJournalPage * pageSize;
      const pageTrades = filtered.slice(pageStart, pageStart + pageSize);
      const pageFrom = filtered.length ? pageStart + 1 : 0;
      const pageTo = Math.min(filtered.length, pageStart + pageSize);
      const netLabel = account.netClosedUsd >= 0 ? '+' + moneyPaper(account.netClosedUsd) : '-' + moneyPaper(Math.abs(account.netClosedUsd));
      const summary = '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Conta consolidada</div><strong class="text-sm text-white">' + moneyPaper(account.equity) + '</strong><div class="text-[9px] text-[#8a8a95]">Patrimônio + aberto: ' + moneyPaper(account.totalEquity) + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Fechadas / abertas</div><strong class="text-sm text-white">' + account.closedCount + ' / ' + account.openPositions.length + '</strong><div class="text-[9px] text-[#8a8a95]">Flutuante: ' + (account.unrealizedPnl >= 0 ? '+' : '-') + moneyPaper(Math.abs(account.unrealizedPnl)) + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Win rate</div><strong class="text-sm text-white">' + account.winRate.toFixed(1) + '%</strong><div class="text-[9px] text-[#8a8a95]">' + account.wins + ' ganhos · ' + account.losses + ' perdas</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">PnL fechado</div><strong class="text-sm ' + (account.netClosedUsd >= 0 ? 'sem-good' : 'sem-bad') + '">' + netLabel + '</strong><div class="text-[9px] text-[#8a8a95]">Profit factor: ' + (Number.isFinite(account.profitFactor) ? account.profitFactor.toFixed(2) : '∞') + '</div></div>' +
      '</div>';

      const controls = '<div class="flex flex-wrap items-center justify-between gap-2 mb-2 text-[10px]">' +
        '<select id="eq-paper-journal-filter" class="px-2 py-1.5 rounded-lg bg-terminal-950 border border-terminal-700 text-[#e4e4e7]">' +
          '<option value="all" ' + (filter === 'all' ? 'selected' : '') + '>Todas as origens (' + closed.length + ')</option>' +
          '<option value="radar" ' + (filter === 'radar' ? 'selected' : '') + '>Paper Bot Radar (' + closed.filter(function (t) { return t.source === 'PAPER_RADAR'; }).length + ')</option>' +
          '<option value="terminal" ' + (filter === 'terminal' ? 'selected' : '') + '>Paper Terminal (' + closed.filter(function (t) { return t.source === 'PAPER_TERMINAL'; }).length + ')</option>' +
        '</select>' +
        '<div class="flex items-center gap-2"><span class="text-[#8a8a95]">Página ' + ( __eqDeps.state.paperJournalPage + 1) + '/' + totalPages + ' · ' + pageFrom + '–' + pageTo + ' de ' + filtered.length + '</span>' +
          '<button id="eq-paper-journal-prev" type="button" ' + (__eqDeps.state.paperJournalPage <= 0 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">‹</button>' +
          '<button id="eq-paper-journal-next" type="button" ' + (__eqDeps.state.paperJournalPage >= totalPages - 1 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">›</button></div>' +
      '</div>';

      const rows = pageTrades.map(function (t) {
        const pnl = t.netUsd === null ? '—' : ((t.netUsd >= 0 ? '+' : '-') + moneyPaper(Math.abs(t.netUsd)));
        const roe = t.roePct === null ? '—' : pctPaper(t.roePct);
        const mfe = t.mfePct === null ? '—' : pctPaper(t.mfePct);
        const mae = t.maePct === null ? '—' : pctPaper(t.maePct);
        const when = t.closedAtMs ? new Date(t.closedAtMs).toLocaleString() : '—';
        const detail = renderTradeDetails(t);
        return '<tr data-paper-trade-id="' + escapePaperHtml(t.id) + '" class="border-b border-terminal-800/60">' +
          '<td class="py-2 px-2 whitespace-nowrap text-[#a1a1aa]">' + escapePaperHtml(when) + '</td>' +
          '<td class="py-2 px-2"><strong class="text-white">' + escapePaperHtml(t.symbol) + '</strong><div class="text-[9px] text-[#8a8a95]">' + t.sourceLabel + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap">$' + (t.entry === null ? '—' : (0, __eqDeps.fmtPrice)(t.entry)) + ' → $' + (t.exit === null ? '—' : (0, __eqDeps.fmtPrice)(t.exit)) + '</td>' +
          '<td class="py-2 px-2 min-w-[150px]"><span class="' + (t.side === 'LONG' ? 'sem-good' : 'sem-bad') + '">' + t.side + '</span><div class="text-[9px] text-[#a1a1aa]">' + escapePaperHtml(t.strategy) + ' · ' + escapePaperHtml(t.tf) + '</div><div class="text-[9px] text-[#8a8a95]">' + escapePaperHtml(t.reason) + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap"><div>MFE ' + mfe + '</div><div class="text-[9px] text-[#8a8a95]">MAE ' + mae + '</div></td>' +
          '<td class="py-2 px-2 whitespace-nowrap">' + roe + '</td>' +
          '<td class="py-2 px-2 text-right whitespace-nowrap font-bold ' + (t.netUsd !== null && t.netUsd >= 0 ? 'sem-good' : 'sem-bad') + '">' + pnl + '</td>' +
          '<td class="py-2 px-2"><details class="text-[10px]"><summary class="cursor-pointer text-[#a1a1aa]">Detalhes</summary><div class="min-w-[240px] py-2">' + detail + '</div></details></td>' +
        '</tr>';
      }).join('');

      const jBox = document.getElementById('journalTableWrap');
      if (jBox) {
        const expandedTradeIds = new Set(Array.from(jBox.querySelectorAll('tr[data-paper-trade-id] details[open]'))
          .map(function (details) { return details.closest('tr')?.getAttribute('data-paper-trade-id'); }).filter(Boolean));
        jBox.innerHTML = summary + controls + (pageTrades.length
          ? '<table class="w-full min-w-[780px] text-left font-mono text-[10px] border-collapse"><thead><tr class="border-b border-terminal-800 text-[#8a8a95]"><th class="py-2 px-2">Fechado em</th><th class="py-2 px-2">Ativo / origem</th><th class="py-2 px-2">Entrada → Saída</th><th class="py-2 px-2">Lado / Setup</th><th class="py-2 px-2">MFE / MAE</th><th class="py-2 px-2">ROE</th><th class="py-2 px-2 text-right">PnL líquido</th><th class="py-2 px-2">Dados</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : '<div class="text-xs text-[#8a8a95] bg-terminal-950 rounded-xl p-3">Nenhuma operação encerrada para este filtro.</div>');
        jBox.querySelectorAll('tr[data-paper-trade-id]').forEach(function (row) {
          if (!expandedTradeIds.has(row.getAttribute('data-paper-trade-id'))) return;
          const details = row.querySelector('details');
          if (details) details.open = true;
        });
      }
      const filterEl = document.getElementById('eq-paper-journal-filter');
      if (filterEl) filterEl.onchange = function () { __eqDeps.state.paperJournalFilter = filterEl.value || 'all'; __eqDeps.state.paperJournalPage = 0; renderRiskAndPaperBot(); };
      const prev = document.getElementById('eq-paper-journal-prev');
      if (prev) prev.onclick = function () { __eqDeps.state.paperJournalPage = Math.max(0, __eqDeps.state.paperJournalPage - 1); renderRiskAndPaperBot(); };
      const next = document.getElementById('eq-paper-journal-next');
      if (next) next.onclick = function () { __eqDeps.state.paperJournalPage += 1; renderRiskAndPaperBot(); };

      document.querySelectorAll('[data-paper-account-close]').forEach(function (button) {
        button.onclick = function () {
          const id = button.getAttribute('data-paper-account-close');
          const source = button.getAttribute('data-paper-account-source');
          if (source === 'PAPER_RADAR') {
            const api = root.EncryptosPaperTelegram;
            const runtime = api && typeof api.getState === 'function' ? api.getState() : null;
            const pos = runtime && Array.isArray(runtime.openPositions) ? runtime.openPositions.find(function (p) { return String(p.id) === String(id); }) : null;
            if (!pos || !api || typeof api.closePaperPosition !== 'function') {
              (0, __eqDeps.showToast)('Posição do Paper Bot Radar não encontrada; nenhuma alteração foi feita.', 'warn');
              return;
            }
            api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
          } else {
            if (typeof window.closePaperPositionManual === 'function') window.closePaperPositionManual(id);
          }
        };
      });
      if (typeof window.recalcPosition === 'function') window.recalcPosition();
    }

    function syncGlobalMasterStrategyBanner() {
      const banner = document.getElementById('globalStrategyBanner');
      const nameEl = document.getElementById('globalStrategyName');
      const metaEl = document.getElementById('globalStrategyMeta');
      if (!banner || !nameEl) return;
      const master = window.EncryptosBacktestEngine && typeof window.EncryptosBacktestEngine.getGlobalPanelStrategy === 'function'
        ? window.EncryptosBacktestEngine.getGlobalPanelStrategy()
        : null;
      if (master) {
        banner.classList.remove('hidden');
        nameEl.textContent = master.name;
        if (metaEl) metaEl.textContent = (master.originSymbol ? 'Origem: ' + master.originSymbol + ' • ' : '') +
          'Surf: ' + master.riskPid + ' • Ativa no Loop & Lote';
      } else {
        banner.classList.add('hidden');
      }
    }

    root.exportUnifiedPaperAccountCsv = function () {
      const account = getUnifiedPaperAccountSnapshot();
      const headers = ['ID', 'Origem', 'Pipeline', 'Signal ID', 'Ciclo Sinal', 'Score Sinal', 'Score Mínimo', 'ML %', 'OOS Net %', 'Backtest Trades', 'Backtest Win Rate %', 'Neural Verdict', 'Data abertura', 'Data fechamento', 'Ativo', 'TF', 'Lado', 'Alavancagem', 'Setup', 'Entrada', 'Saída', 'Stop inicial', 'Stop final', 'Liq1', 'Liq2', 'Surf', 'Qtd', 'Notional', 'Margem', 'Gross USD', 'Taxas USD', 'Net USD', 'ROE %', 'MFE %', 'MAE %', 'Parciais', 'Motivo', 'Telegram', 'Telegram Message ID', 'OI Trend', 'RSI', 'TPS Ratio'];
      const csv = function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; };
      const lines = account.closedTrades.map(function (t) {
        return [
          t.id, t.sourceLabel, t.sourcePipeline, t.signalId, t.signalCycle, t.signalScore, t.signalScoreThreshold,
          t.signalMlProb, t.signalStats?.oosNetPct, t.signalStats?.totalExec, t.signalStats?.winRate,
          t.signalNeuralVerdict, t.openedAt, t.closedAt, t.symbol, t.tf, t.side, t.leverage, t.strategy,
          t.entry, t.exit, t.initialStop, t.finalStop, t.liq1, t.liq2, t.target, t.qtyInitial,
          t.notional, t.margin, t.grossUsd, t.feesUsd, t.netUsd, t.roePct, t.mfePct, t.maePct,
          t.partialCount, t.reason, t.telegramEntryStatus, t.telegramMessageId,
          t.signalMetrics?.oiTrend, t.signalMetrics?.rsi, t.signalMetrics?.tpsJumpRatio
        ].map(csv).join(',');
      });
      const blob = new Blob(['\uFEFF' + [headers.map(csv).join(',')].concat(lines).join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'encryptos_conta_paper_consolidada_' + Date.now() + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
      (0, __eqDeps.showToast)('Diário unificado exportado em CSV.', 'success');
    };

    root.getUnifiedPaperAccountSnapshot = getUnifiedPaperAccountSnapshot;
    root.closeUnifiedPaperPosition = function (id, source) {
      if (source === 'PAPER_RADAR') {
        const api = root.EncryptosPaperTelegram;
        const runtime = api && typeof api.getState === 'function' ? api.getState() : null;
        const pos = runtime && Array.isArray(runtime.openPositions) ? runtime.openPositions.find(function (p) { return String(p.id) === String(id); }) : null;
        if (pos && api && typeof api.closePaperPosition === 'function') return api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
        return null;
      }
      const pos = __eqDeps.state.openPositions.find(function (p) { return String(p.id) === String(id); });
      if (pos) return closePaperPosition(pos, __eqDeps.state.livePrices[pos.symbol] || pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
      return null;
    };

    if (typeof root.addEventListener === 'function') {
      ['eq5:paperbot-opened', 'eq5:paperbot-closed', 'eq5:paperbot-account-updated'].forEach(function (eventName) {
        root.addEventListener(eventName, function () {
          if (__eqDeps.state.activeTab === 'risk') renderRiskAndPaperBot();
        });
      });
    }

    return {
      checkRiskGuards, fillCalculator, closePaperPosition, renderRiskAndPaperBot,
      syncGlobalMasterStrategyBanner, getUnifiedPaperAccountSnapshot
    };
  };
})(window);

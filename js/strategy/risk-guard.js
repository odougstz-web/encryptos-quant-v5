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
      const strategyText = [
        record.strategyKey, record.strategyBucket, record.strategyName,
        record.viaLabel, record.setupTag, record.strategy
      ].filter(Boolean).join(' ').toUpperCase();
      const strategyMatch = strategyText.match(/\b(E1|E2|E3)(?:[_\s.-]|$)/);
      const strategyKey = strategyMatch ? strategyMatch[1] : (['E1', 'E2', 'E3'].includes(String(record.strategyKey || '').toUpperCase()) ? String(record.strategyKey).toUpperCase() : 'OTHER');
      const isCloud = source === 'PAPER_CLOUD';
      const f=record.mlEntryV3, receipt=record.legacyPaperReceipt;
      const captured=isCloud && f?.schema==='PAPER_V14_USDM_VEC16_V1' && f.symbol===record.symbol &&
        f.tf===record.tf && f.setup===strategyKey && Number.isSafeInteger(f.asOfMs) &&
        typeof f.eventId==='string' && f.eventId.length>0 && receipt?.eventId===f.eventId &&
        receipt.decidedMs===f.asOfMs && Array.isArray(f.vec16) && f.vec16.length===16 &&
        f.vec16.every(x=>Number.isFinite(x)&&Math.abs(x)<=1) ? f:null;
      const notional = finitePaper([record.notionalInitial, record.notional]);
      const leverage = finitePaper([record.leverage]);
      const roePct = finitePaper([record.roePct, record.roe]);
      const storedNetPct = finitePaper([record.netPct]);
      const netPct = storedNetPct !== null
        ? storedNetPct
        : (net !== null && notional !== null && notional > 0
          ? Number(((net / notional) * 100).toFixed(4))
          : (roePct !== null && leverage !== null && leverage > 0
            ? Number((roePct / leverage).toFixed(4))
            : null));
      return {
        id: id || (source + '_' + record.symbol + '_' + closedAtMs),
        source: source,
        sourceLabel: isCloud ? 'Nuvem 24/7 · Cloud Worker' : (source === 'PAPER_RADAR' ? 'Paper Bot Radar' : 'Paper Terminal'),
        sourcePipeline: String(record.sourcePipeline || (isCloud ? 'CLOUD_TELEGRAM_WORKER' : (source === 'PAPER_RADAR' ? 'LOCAL_PAPERBOT' : 'PAPER_TERMINAL'))),
        strategyKey: strategyKey,
        strategyBucket: String(record.strategyBucket || ''),
        subBotId: String(record.subBotId || record.botId || ''),
        phase: String(record.phase || (record.signalAudit && (record.signalAudit.phase || record.signalAudit.highestPhase)) || ''),
        trapType: String(record.trapType || ''),
        mlOutcome: String(record.mlOutcome || ''),
        vec8: Array.isArray(record.vec8) ? record.vec8.slice(0, 8) : null,
        vec16: captured ? captured.vec16.slice() : Array.isArray(record.vec16) ? record.vec16.slice(0, 16) : null,
        mlEntryV3: captured,
        signalId: record.signalId ? String(record.signalId) : null,
        signalCycle: finitePaper([record.signalCycle]),
        signalScore: finitePaper([record.signalScore]),
        signalScoreRaw: finitePaper([record.signalScoreRaw]),
        signalScoreThreshold: finitePaper([record.signalScoreThreshold]),
        signalMlProb: finitePaper([record.signalMlProb, record.mlProbAtEntry, record.mlProb]),
        signalNeuralVerdict: String(record.signalNeuralVerdict || ''),
        signalStats: record.signalStats && typeof record.signalStats === 'object' ? {
          totalExec: finitePaper([record.signalStats.totalExec]),
          winRate: finitePaper([record.signalStats.winRate]),
          oosNetPct: finitePaper([record.signalStats.oosNetPct]),
          netReturnPct: finitePaper([record.signalStats.netReturnPct])
        } : null,
        signalMetrics: record.signalMetrics && typeof record.signalMetrics === 'object' ? record.signalMetrics : null,
        signalAudit: record.signalAudit && typeof record.signalAudit === 'object' ? record.signalAudit : null,
        signalReasons: Array.isArray(record.signalReasons) ? record.signalReasons.slice(0, 12) : (Array.isArray(record.signalAudit && record.signalAudit.reasons) ? record.signalAudit.reasons.slice(0, 12) : []),
        telegramMessageId: record.telegramEntryMessageId || record.telegramMessageId || null,
        symbol: String(record.symbol).toUpperCase(),
        side: String(record.side || 'LONG').toUpperCase(),
        tf: String(record.tf || '—'),
        strategy: String(record.strategyName || record.viaLabel || record.setupTag || record.strategyKey || 'Estratégia não registrada'),
        leverage: leverage,
        entry: finitePaper([record.entry, record.entryPrice]),
        exit: finitePaper([record.exit, record.exitPrice]),
        initialStop: finitePaper([record.initialStop, record.stopAtEntry, record.stop, record.stopPrice]),
        finalStop: finitePaper([record.finalStop, record.activeStop, record.stop, record.stopPrice]),
        liq1: finitePaper([record.liq1, record.target1]),
        liq2: finitePaper([record.liq2]),
        target: finitePaper([record.target, record.target2, record.surfTarget]),
        qtyInitial: finitePaper([record.qtyInitial, record.initialQty, record.qty, record.quantity]),
        qtyClosed: finitePaper([record.qtyClosed, record.qty]),
        qtyRemaining: finitePaper([record.qtyRemaining], 0),
        notional: notional,
        margin: finitePaper([record.marginUsd, record.margin]),
        grossUsd: finitePaper([record.grossUsd]),
        feesUsd: finitePaper([record.feesUsd]),
        netUsd: net,
        netPct: netPct,
        roePct: roePct,
        mfePct: finitePaper([record.maxWavePct, record.maxFavorablePct, record.mfePct]),
        maePct: finitePaper([record.maxAdversePct, record.maePct]),
        oiTrend: finitePaper([record.oiTrend]),
        partials: partials,
        partialCount: finitePaper([record.partialCount], partials.length),
        beLocked: Boolean(record.beLocked || record.hitLiq1 || record.partialTaken),
        hitLiq1: Boolean(record.hitLiq1 || record.partialTaken),
        hitLiq2: Boolean(record.hitLiq2),
        telegramEntryStatus: String(record.telegramEntryStatus || (source === 'PAPER_RADAR' || isCloud ? 'untracked' : 'not_applicable')),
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
      const canonicalLedger = root.EncryptosBacktestTelegramPaper?.getPaperLedger?.();
      const canonicalState = canonicalLedger && typeof canonicalLedger.getCachedState === 'function'
        ? canonicalLedger.getCachedState() : null;
      const canonicalLedgerReady = Boolean(
        canonicalState &&
        Number(canonicalState.account?.equityUsd) > 0 &&
        canonicalState.migrations?.browser_v1 &&
        canonicalState.migrations?.cloud_v1
      );
      const ptgApi = root.EncryptosPaperTelegram;
      let ptgState = null;
      let ptgConfig = {};
      let sharedRiskConfig = {};
      try {
        if (ptgApi && typeof ptgApi.getState === 'function') ptgState = ptgApi.getState() || null;
        if (ptgApi && typeof ptgApi.getConfig === 'function') ptgConfig = ptgApi.getConfig() || {};
      } catch (_) {}
      try {
        const engineControl = root.EncryptosEngineControl;
        if (engineControl && typeof engineControl.getConfig === 'function') {
          sharedRiskConfig = engineControl.getConfig()?.risk || {};
        }
      } catch (_) {}
      const allowUnlimitedPaperEntries = typeof sharedRiskConfig.allowUnlimitedPaperEntries === 'boolean'
        ? sharedRiskConfig.allowUnlimitedPaperEntries
        : ptgConfig.allowUnlimitedPaperEntries === true;
      const maxOpenPositions = allowUnlimitedPaperEntries ? 0
        : Math.max(1, Math.min(50, Math.round(
          finitePaper([sharedRiskConfig.maxOpenPositions, ptgConfig.maxOpenPositions, risk.maxOpenPositions], 6) || 6
        )));
      const maxOpenLong = allowUnlimitedPaperEntries ? 0
        : Math.max(1, Math.min(50, Math.round(finitePaper([sharedRiskConfig.maxOpenLong, ptgConfig.maxOpenLong], 4) || 4)));
      const maxOpenShort = allowUnlimitedPaperEntries ? 0
        : Math.max(1, Math.min(50, Math.round(finitePaper([sharedRiskConfig.maxOpenShort, ptgConfig.maxOpenShort], 3) || 3)));
      const configuredDailyTrades = finitePaper([sharedRiskConfig.maxTradesPerDay, risk.maxTradesPerDay, ptgConfig.maxTradesShift], 3);
      const maxTradesPerDay = allowUnlimitedPaperEntries ? 0
        : Math.max(1, Math.min(100, Math.round(configuredDailyTrades || 3)));

      const terminalEquity = finitePaper([risk.currentEquity], finitePaper([risk.startingEquity], 10000));
      const terminalStart = finitePaper([risk.startingEquity], terminalEquity);
      const telegramInitial = finitePaper([ptgState && ptgState.initialEquity, ptgConfig.capital], 1000);
      const telegramEquity = finitePaper([ptgState && ptgState.equity], telegramInitial);
      const telegramRealizedDelta = telegramEquity - telegramInitial;
      const legacyLocalEquityUsd = terminalEquity + telegramRealizedDelta;
      const legacyEquity = legacyLocalEquityUsd + (Number(root.EncryptosBacktestTelegramPaper?.getRealizedPaperUsd?.()) || 0);
      const todayKey = new Date().toISOString().slice(0, 10);
      const radarDayIsCurrent = !ptgState || !ptgState.dayKey || ptgState.dayKey === todayKey;
      const telegramDayStart = radarDayIsCurrent
        ? finitePaper([ptgState && ptgState.dayStartEquity], telegramInitial)
        : telegramEquity;
      const telegramDailyPnl = radarDayIsCurrent ? telegramEquity - telegramDayStart : 0;
      const cloudDay = root.EncryptosBacktestTelegramPaper?.getPaperDay?.();
      const currentCloudDay = cloudDay?.date === todayKey ? cloudDay : null;
      const legacyDailyPnl = (terminalEquity - terminalStart) + telegramDailyPnl + (currentCloudDay?.closedPnlUsd || 0);
      const canonicalDaily = canonicalLedgerReady && canonicalState.daily && canonicalState.daily.date === todayKey
        ? canonicalState.daily : null;
      const canonicalEquity = Number(canonicalState && canonicalState.account && canonicalState.account.equityUsd);
      const equity = Number.isFinite(canonicalEquity) && canonicalEquity > 0 ? canonicalEquity : legacyEquity;
      const localEquityUsd = equity;
      const dailyPnl = canonicalDaily ? finitePaper([canonicalDaily.netUsd], 0) : legacyDailyPnl;
      const dailyStartEquity = Math.max(1, canonicalDaily && Number(canonicalDaily.startingEquityUsd) > 0
        ? Number(canonicalDaily.startingEquityUsd) : equity - dailyPnl);
      const dailyPnlPct = (dailyPnl / dailyStartEquity) * 100;
      const tradesToday = canonicalDaily
        ? Math.max(0, Math.floor(finitePaper([canonicalDaily.tradesOpened], 0)))
        : finitePaper([risk.tradesToday], 0) + (radarDayIsCurrent ? finitePaper([ptgState && ptgState.tradesToday], 0) : 0) + finitePaper([currentCloudDay && currentCloudDay.count], 0);
      const canonicalOpenRows = Object.values(canonicalState && canonicalState.positions || {}).filter(function (position) {
        return ['OPEN', 'CLOSING'].includes(String(position && position.status || '').toUpperCase());
      });
      const snapshotFor = function (position) {
        return Object.assign({}, position && position.snapshot || {}, {
          id: position.id, symbol: position.symbol, side: position.side,
          source: position.source, status: position.status
        });
      };
      const terminalPositions = (canonicalLedgerReady
        ? canonicalOpenRows.filter(function (position) {
            return String(position.source || '').toUpperCase() === 'PAPER_TERMINAL';
          }).map(snapshotFor)
        : (Array.isArray(terminalState.openPositions) ? terminalState.openPositions : [])
            .filter(function (position) { return String(position.status || '').toUpperCase() !== 'CLOSED'; })
            .map(function (position) { return Object.assign({}, position, { source: 'PAPER_TERMINAL' }); }));
      const telegramPositions = (canonicalLedgerReady
        ? canonicalOpenRows.filter(function (position) {
            return String(position.source || '').toUpperCase() === 'PAPER_RADAR';
          }).map(snapshotFor)
        : (Array.isArray(ptgState && ptgState.openPositions) ? ptgState.openPositions : [])
            .filter(function (position) { return String(position.status || '').toUpperCase() !== 'CLOSED'; })
            .map(function (position) { return Object.assign({}, position, { source: 'PAPER_RADAR' }); }));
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
        // Realized partials already changed canonical equity; only the remaining
        // mark-to-market leg belongs in unrealized account equity.
        const accountUnrealized = leg ? leg.net : null;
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

      // Only v2 publishes simulated fills. Legacy positions contribute exposure only.
      let unpricedCloud = false;
      let cloudPnl = 0;
      const cloudPaperApi = root.EncryptosBacktestTelegramPaper;
      const cloudOpenRows = canonicalLedgerReady
        ? canonicalOpenRows.filter(function (position) {
            return String(position.source || '').toUpperCase() === 'PAPER_CLOUD';
          }).map(snapshotFor)
        : (cloudPaperApi && typeof cloudPaperApi.getCloudOpenTrades === 'function'
            ? cloudPaperApi.getCloudOpenTrades() : []);
      const cloudOpenPositions = [];
      cloudOpenRows.forEach(function (p) {
        if (!p || !p.symbol) return;
        const symbol = String(p.symbol).toUpperCase();
        const id = String(p.uid || p.id || ('CLOUD_OPEN_' + symbol + '_' + (p.openedSec || 0)));
        if (seenOpen.has(id)) return;
        seenOpen.add(id);
        cloudOpenPositions.push(p);
        const sim = p.simulation || {
          qty: finitePaper([p.sizingSnapshot?.plannedQty, p.qtyInitial, p.qty]),
          remaining: finitePaper([p.remWeight, p.remainingFraction], 1),
          margin: finitePaper([p.sizingSnapshot?.plannedMarginUsd, p.marginUsd]),
          partials: Array.isArray(p.partials) ? p.partials : []
        };
        const cloudEntry = finitePaper([p.entry]);
        const cloudMark = finitePaper([p.lastPrice, p.exit, p.mark, cloudEntry]);
        const priced = sim?.qty > 0 && sim.margin > 0 && sim.remaining >= 0 && sim.remaining <= 1 &&
          cloudEntry > 0 && cloudMark > 0 && Array.isArray(sim.partials);
        const realized = priced ? sim.partials.reduce((sum, x) => sum + x.netUsd, 0) : null;
        const leg = priced ? netPaperLeg(p.side, cloudEntry, cloudMark, sim.qty * sim.remaining, 0.0015) : null;
        const pnl = leg ? realized + leg.gross - leg.fees : null;
        if (pnl === null) unpricedCloud = true;
        else cloudPnl += leg.net;
        positions.push({
          id: id,
          source: 'PAPER_CLOUD',
          sourceLabel: 'Nuvem 24/7 · Cloud Worker',
          sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
          symbol: symbol,
          side: String(p.side || 'LONG').toUpperCase(),
          tf: String(p.tf || '—'),
          strategy: String(p.setupTag || p.strategyName || p.strategyKey || 'Telegram Cloud'),
          entry: cloudEntry,
          mark: cloudMark,
          initialStop: finitePaper([p.initialStop, p.stop]),
          stop: finitePaper([p.stop]),
          liq1: finitePaper([p.liq1]),
          liq2: finitePaper([p.liq2]),
          target: finitePaper([p.target]),
          qtyInitial: priced ? sim.qty : null,
          qtyRemaining: priced ? sim.qty * sim.remaining : null,
          leverage: finitePaper([p.leverage]),
          notional: priced ? sim.qty * cloudEntry : null,
          margin: priced ? sim.margin : null,
          realizedUsd: realized,
          feesUsd: leg ? sim.partials.reduce((sum, x) => sum + x.feesUsd, leg.fees) : null,
          pnlUsd: pnl,
          pnlReady: priced,
          roePct: finitePaper([p.roePct]),
          mfePct: finitePaper([p.mfePct]),
          maePct: finitePaper([p.maePct]),
          partialCount: finitePaper([p.partialCount], 0),
          beLocked: Boolean(p.beLocked),
          telegramEntryStatus: String(p.telegramEntryStatus || 'untracked'),
          openedAt: finitePaper([p.openedSec])
        });
      });

      const ptgJournal = Array.isArray(ptgState && ptgState.journal) ? ptgState.journal : [];
      const terminalJournal = Array.isArray(terminalState.journal) ? terminalState.journal : [];
      const seenClosed = new Set();
      const closedTrades = [];
      if (canonicalLedgerReady) {
        // Once both one-time migrations are committed, the ledger is the only
        // historical authority for all three executors. Local journals are caches.
        const canonicalClosedRows = Object.values(canonicalState.positions || {}).filter(function (position) {
          return String(position && position.status || '').toUpperCase() === 'CLOSED';
        }).map(function (position) {
          const closeRecord = position.closeRecord && typeof position.closeRecord === 'object'
            ? position.closeRecord : {};
          const canonicalHistory = closeRecord.history && typeof closeRecord.history === 'object'
            ? closeRecord.history : closeRecord;
          return Object.assign({}, position.snapshot || {}, canonicalHistory, {
            id: position.id,
            source: position.source,
            closedAt: position.closedAt || canonicalHistory.closedAt || canonicalHistory.closedSec
          });
        });
        canonicalClosedRows.forEach(function (record) {
          const source = String(record.source || '').toUpperCase();
          const normalized = normalizeClosedTrade(record, source);
          if (!normalized || seenClosed.has(normalized.id)) return;
          seenClosed.add(normalized.id);
          closedTrades.push(normalized);
        });
      } else {
        // Pre-migration compatibility only. Once the markers exist these local
        // journals are never merged into the account a second time.
        ptgJournal.forEach(function (record) {
          const normalized = normalizeClosedTrade(record, 'PAPER_RADAR');
          if (!normalized || seenClosed.has(normalized.id)) return;
          seenClosed.add(normalized.id);
          closedTrades.push(normalized);
        });
        terminalJournal.forEach(function (record) {
          const normalized = normalizeClosedTrade(record, 'PAPER_TERMINAL');
          if (!normalized || seenClosed.has(normalized.id)) return;
          seenClosed.add(normalized.id);
          closedTrades.push(normalized);
        });
        const legacyCloudHistory = root.EncryptosBacktestTelegramPaper?.getCloudClosedTrades?.() || [];
        legacyCloudHistory.forEach(function (record) {
          const normalized = normalizeClosedTrade(record, 'PAPER_CLOUD');
          if (!normalized || seenClosed.has(normalized.id)) return;
          seenClosed.add(normalized.id);
          closedTrades.push(normalized);
        });
      }
      closedTrades.sort(function (a, b) { return b.closedAtMs - a.closedAtMs; });

      const known = closedTrades.filter(function (t) { return t.netUsd !== null; });
      const knownWins = known.filter(function (t) { return t.netUsd > 0.005; });
      const knownLosses = known.filter(function (t) { return t.netUsd < -0.005; });
      const classified = closedTrades.filter(function (t) { return t.netUsd !== null || t.roePct !== null; });
      const outcomeValue = function (t) { return t.netUsd !== null ? t.netUsd : t.roePct; };
      const wins = classified.filter(function (t) { return outcomeValue(t) > (t.netUsd !== null ? 0.005 : 0.05); });
      const losses = classified.filter(function (t) { return outcomeValue(t) < (t.netUsd !== null ? -0.005 : -0.05); });
      const breakevens = classified.length - wins.length - losses.length;
      const netClosed = known.reduce(function (sum, t) { return sum + t.netUsd; }, 0);
      const grossWins = knownWins.reduce(function (sum, t) { return sum + t.netUsd; }, 0);
      const grossLosses = Math.abs(knownLosses.reduce(function (sum, t) { return sum + t.netUsd; }, 0));
      const profitFactor = grossLosses > 0 ? grossWins / grossLosses : (grossWins > 0 ? Infinity : 0);
      let consecutiveLosses = 0;
      let lastLossAt = 0;
      const localRiskTrades = closedTrades.slice();
      for (const trade of localRiskTrades) {
        if (trade.netUsd === null || Math.abs(trade.netUsd) <= 0.005) continue;
        if (trade.netUsd < 0) {
          consecutiveLosses += 1;
          if (!lastLossAt) lastLossAt = trade.closedAtMs || 0;
        } else {
          break;
        }
      }
      if (canonicalDaily) {
        consecutiveLosses = Math.max(0, Math.floor(finitePaper([canonicalDaily.consecutiveLosses], 0)));
      } else if (!localRiskTrades.length) {
        consecutiveLosses = Math.max(
          finitePaper([risk.consecutiveLosses], 0),
          radarDayIsCurrent ? finitePaper([ptgState && ptgState.consecutiveLosses], 0) : 0
        );
      }
      const fallbackPauseUntil = finitePaper([ptgState && ptgState.pauseUntilTs], 0);
      const pauseUntilTs = canonicalDaily
        ? finitePaper([canonicalDaily.pauseUntilTs], 0)
        : (consecutiveLosses >= 2 && lastLossAt
          ? lastLossAt + 60 * 60000
          : fallbackPauseUntil);

      return {
        localEquityUsd, equity: equity,
        // Never present a complete USD equity/PnL while a Cloud position has no
        // verified quantity/fill ledger. Local components remain available separately.
        totalEquity: unpricedCloud ? null : equity + unrealizedPnl + cloudPnl,
        unrealizedPnl: unpricedCloud ? null : unrealizedPnl + cloudPnl,
        localUnrealizedPnlUsd: unrealizedPnl,
        hasUnpricedCloudOpenPositions: unpricedCloud,
        cloudOpenPositionsCount: cloudOpenPositions.length,
        dailyPnl: dailyPnl,
        dailyPnlPct: dailyPnlPct,
        dailyStartEquity: dailyStartEquity,
        localDay: { date: todayKey, netUsd: dailyPnl, count: tradesToday, maxTrades: maxTradesPerDay,
          maxDailyDdPct: Number(ptgConfig.maxDailyDdPct) || 1.5, pauseUntilTs },
        tradesToday: tradesToday,
        maxOpenPositions: maxOpenPositions,
        maxOpenLong: maxOpenLong,
        maxOpenShort: maxOpenShort,
        allowUnlimitedPaperEntries: allowUnlimitedPaperEntries,
        maxTradesPerDay: maxTradesPerDay,
        consecutiveLosses: consecutiveLosses,
        pauseUntilTs: pauseUntilTs,
        maxConsecutiveLosses: finitePaper([risk.maxConsecutiveLosses], 2),
        openPositions: positions,
        closedTrades: closedTrades,
        canonicalLedgerReady: canonicalLedgerReady,
        canonicalLedgerRevision: canonicalState ? Number(canonicalState.revision) || 0 : null,
        canonicalDaily: canonicalState && canonicalState.daily ? Object.assign({}, canonicalState.daily) : null,
        closedCount: closedTrades.length,
        wins: wins.length,
        losses: losses.length,
        breakevens: breakevens,
        classifiedCount: classified.length,
        knownUsdCount: known.length,
        unknownUsdCount: closedTrades.length - known.length,
        winRate: classified.length ? (wins.length / classified.length) * 100 : 0,
        netClosedUsd: netClosed,
        profitFactor: profitFactor,
        telegramRealizedDelta: telegramRealizedDelta,
        terminalEquity: terminalEquity,
        telegramEquity: telegramEquity
      };
    }

    root.restoreTerminalPaperPositionsFromLedger = function (canonicalRows) {
      const rows = Array.isArray(canonicalRows) ? canonicalRows : [];
      const byId = new Map(rows.map(function (row) { return [String(row.id || ''), row]; }).filter(function (pair) { return pair[0]; }));
      const ledgerApi = root.EncryptosBacktestTelegramPaper;
      const ledger = ledgerApi && typeof ledgerApi.getPaperLedger === 'function' ? ledgerApi.getPaperLedger() : null;
      const canonicalState = ledger && typeof ledger.getCachedState === 'function' ? ledger.getCachedState() : null;
      const canonicalEquity = Number(canonicalState && canonicalState.account && canonicalState.account.equityUsd);
      if (!Array.isArray(__eqDeps.state.journal)) __eqDeps.state.journal = [];
      let restored = 0;
      let closedRecovered = 0;
      let updated = 0;

      for (let i = __eqDeps.state.openPositions.length - 1; i >= 0; i--) {
        const local = __eqDeps.state.openPositions[i];
        if (String(local.source || '').toUpperCase() !== 'PAPER_TERMINAL') continue;
        const canonical = byId.get(String(local.id));
        if (!canonical) continue;
        const status = String(canonical.status || '').toUpperCase();
        if (status === 'CLOSED') {
          __eqDeps.state.openPositions.splice(i, 1);
          const closeRecord = canonical.closeRecord;
          if (closeRecord && !__eqDeps.state.journal.some(function (record) { return String(record.id) === String(local.id); })) {
            const netUsd = Number(closeRecord.netUsd);
            if (Number.isFinite(netUsd) && !(Number.isFinite(canonicalEquity) && canonicalEquity > 0)) {
              __eqDeps.state.risk.currentEquity = Number((__eqDeps.state.risk.currentEquity + netUsd).toFixed(2));
              if (netUsd < 0) __eqDeps.state.risk.consecutiveLosses += 1;
              else __eqDeps.state.risk.consecutiveLosses = 0;
            }
            __eqDeps.state.journal.unshift(closeRecord);
          }
          closedRecovered++;
        } else if (['OPEN', 'CLOSING'].includes(status) && canonical.snapshot && typeof canonical.snapshot === 'object') {
          Object.assign(local, canonical.snapshot, {
            id: canonical.id,
            source: 'PAPER_TERMINAL',
            paperReservationId: canonical.reservationId || local.paperReservationId || null
          });
          updated++;
        }
      }

      for (const canonical of rows) {
        if (!['OPEN', 'CLOSING'].includes(String(canonical.status || '').toUpperCase())) continue;
        if (__eqDeps.state.openPositions.some(function (position) { return String(position.id) === String(canonical.id); })) continue;
        if (!canonical.snapshot || typeof canonical.snapshot !== 'object') continue;
        __eqDeps.state.openPositions.push(Object.assign({}, canonical.snapshot, {
          id: canonical.id,
          source: 'PAPER_TERMINAL',
          paperReservationId: canonical.reservationId || canonical.snapshot.paperReservationId || null,
          ledgerRecoveredAt: Date.now()
        }));
        restored++;
      }

      for (const canonical of rows) {
        if (String(canonical.status || '').toUpperCase() !== 'CLOSED' || !canonical.closeRecord) continue;
        const id = String(canonical.id || '');
        if (!id || __eqDeps.state.journal.some(function (record) { return String(record.id) === id; })) continue;
        __eqDeps.state.journal.unshift(canonical.closeRecord);
        closedRecovered++;
      }
      if (Number.isFinite(canonicalEquity) && canonicalEquity > 0) {
        __eqDeps.state.risk.currentEquity = Number(canonicalEquity.toFixed(2));
      }
      if (canonicalState && canonicalState.migrations?.browser_v1) {
        const activeRows = rows.filter(function (row) {
          return String(row.source || '').toUpperCase() === 'PAPER_TERMINAL' &&
            ['OPEN', 'CLOSING'].includes(String(row.status || '').toUpperCase()) &&
            row.snapshot && typeof row.snapshot === 'object';
        });
        const activeIds = new Set(activeRows.map(function (row) { return String(row.id); }));
        for (let i = __eqDeps.state.openPositions.length - 1; i >= 0; i--) {
          const local = __eqDeps.state.openPositions[i];
          if (String(local.source || '').toUpperCase() === 'PAPER_TERMINAL' && !activeIds.has(String(local.id))) {
            __eqDeps.state.openPositions.splice(i, 1);
            closedRecovered++;
          }
        }
        // This array belongs to Paper Terminal. Legacy rows often have no source
        // or ID, so filtering only explicit PAPER_TERMINAL labels leaves stale
        // duplicates behind after stable IDs are assigned during migration.
        __eqDeps.state.openPositions = __eqDeps.state.openPositions.filter(function (position) {
          const source = String(position.source || '').toUpperCase();
          return Boolean(source) && source !== 'PAPER_TERMINAL';
        }).concat(activeRows.map(function (row) {
          return Object.assign({}, row.snapshot, { id: row.id, source: 'PAPER_TERMINAL',
            paperReservationId: row.reservationId || row.snapshot.paperReservationId || null });
        }));
        restored = activeRows.length;
      }
      if (restored || closedRecovered || updated || (Number.isFinite(canonicalEquity) && canonicalEquity > 0)) {
        (0, __eqDeps.saveRiskState)();
        (0, __eqDeps.renderRiskAndPaperBot)();
        if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
          root.dispatchEvent(new root.CustomEvent('eq5:paperbot-reconciled', {
            detail: { source: 'PAPER_TERMINAL', restored, closedRecovered, updated, at: Date.now() }
          }));
          root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', {
            detail: { source: 'PAPER_TERMINAL', restored, closedRecovered, updated }
          }));
        }
      }
      return { ok: true, restored, closedRecovered, updated };
    };

    root.getUnifiedPaperAccountSnapshot = getUnifiedPaperAccountSnapshot;

    function checkRiskGuards(side) {
      const account = getUnifiedPaperAccountSnapshot();
      const ddPct = Number(account.dailyPnlPct) || 0;
      if (ddPct <= -(__eqDeps.state.risk.maxDailyDrawdown * 100)) {
        return { ok: false, reason: 'DISJUNTOR DIÁRIO DA CONTA (-1,5%) ATIVADO!' };
      }
      if (account.maxOpenPositions > 0 && account.openPositions.length >= account.maxOpenPositions) {
        return { ok: false, reason: 'LIMITE DE POSIÇÕES DA CONTA ATINGIDO!' };
      }
      const requestedSide = String(side || '').toUpperCase();
      if (requestedSide === 'LONG' || requestedSide === 'SHORT') {
        const sideLimit = requestedSide === 'LONG' ? account.maxOpenLong : account.maxOpenShort;
        const sideCount = account.openPositions.filter((position) => {
          const currentSide = String(position.side || 'LONG').toUpperCase();
          return (currentSide === 'SHORT' || currentSide === 'SELL' ? 'SHORT' : 'LONG') === requestedSide;
        }).length;
        if (sideLimit > 0 && sideCount >= sideLimit) {
          return { ok: false, reason: 'LIMITE DE POSIÇÕES ' + requestedSide + ' DA CONTA ATINGIDO!' };
        }
      }
      if (account.maxTradesPerDay > 0 && account.tradesToday >= account.maxTradesPerDay) {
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

    async function closePaperPosition(pos, exitPrice, reason) {
      const idx = __eqDeps.state.openPositions.findIndex((p) => p.id === pos.id);
      if (idx === -1 || pos.closeInProgress) return null;
      pos.closeInProgress = true;
      const entry = finitePaper([pos.entry, pos.entryPrice]);
      const exit = Number(exitPrice);
      const remQty = finitePaper([pos.remQty, pos.qtyOpen, pos.remainingQty], 0);
      const initialQty = finitePaper([pos.initialQty, pos.qtyInitial, pos.quantity, remQty]);
      const realizedUsd = finitePaper([pos.realizedUsd, pos.realizedPnlUsd], 0);
      if (entry === null || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0 ||
          initialQty === null || initialQty <= 0 || remQty < 0 || initialQty < remQty) {
        pos.closeInProgress = false;
        (0, __eqDeps.showToast)('⚠️ Posição com preço/quantidade incompletos. Mantida aberta para evitar PnL falso.', 'warn');
        return null;
      }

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
      let closeRecord = {
        id: pos.id,
        source: 'PAPER_TERMINAL',
        openedAt,
        openedSec: openedAtMs ? Math.floor(openedAtMs / 1000) : null,
        closedAt,
        symbol: pos.symbol,
        side: pos.side,
        tf: pos.tf || '—',
        leverage: pos.leverage || null,
        viaLabel: pos.viaLabel || pos.strategyName || 'Paper Terminal',
        strategyName: pos.strategyName || pos.viaLabel || 'Paper Terminal',
        entry,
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
        initialQty,
        partials: partials.slice(),
        partialCount: partials.length || (pos.hitLiq1 ? 1 : 0),
        maxFavorablePct: finitePaper([pos.maxFavorablePct, pos.mfePct]),
        maxAdversePct: finitePaper([pos.maxAdversePct, pos.maePct]),
        notionalInitial: pos.notional || pos.notionalInitial || (entry * initialQty),
        marginUsd: pos.marginUsd || pos.margin || null,
        grossUsd,
        feesUsd,
        hitLiq1: Boolean(pos.hitLiq1 || pos.partialTaken),
        hitLiq2: Boolean(pos.hitLiq2),
        beLocked: Boolean(pos.beLocked || pos.hitLiq1),
        reason,
        netUsd,
        roePct: Number.isFinite(Number(pos.marginUsd || pos.margin)) && Number(pos.marginUsd || pos.margin) > 0
          ? Number((netUsd / Number(pos.marginUsd || pos.margin) * 100).toFixed(2))
          : null,
        telegramEntryStatus: 'not_applicable'
      };

      const ledgerApi = root.EncryptosBacktestTelegramPaper;
      const ledger = ledgerApi && typeof ledgerApi.getPaperLedger === 'function' ? ledgerApi.getPaperLedger() : null;
      if (!ledger) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        (0, __eqDeps.saveRiskState)();
        (0, __eqDeps.showToast)('⚠️ Ledger Paper indisponível. Posição permanece aberta até confirmar fechamento.', 'warn');
        return null;
      }
      let canonicalClose;
      try {
        const canonicalState = await ledger.read();
        if (!canonicalState.migrations?.browser_v1 || !canonicalState.migrations?.cloud_v1) {
          throw new Error('Migração inicial dos livros Paper ainda não foi concluída.');
        }
        canonicalClose = await ledger.closePosition(pos.id, closeRecord);
        if (!canonicalClose.ok) {
          pos.closeInProgress = false;
          pos.closeSyncPending = true;
          (0, __eqDeps.saveRiskState)();
          (0, __eqDeps.showToast)('⚠️ Fechamento canônico pendente: ' + (canonicalClose.reason || 'ledger'), 'warn');
          return null;
        }
        pos.closeSyncPending = false;
      } catch (ledgerError) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        (0, __eqDeps.saveRiskState)();
        (0, __eqDeps.showToast)('⚠️ Fechamento não confirmado no ledger: ' + (ledgerError?.message || ledgerError), 'warn');
        return null;
      }

      const currentIdx = __eqDeps.state.openPositions.findIndex((position) => position.id === pos.id);
      if (currentIdx < 0) return canonicalClose.position?.closeRecord || closeRecord;

      const journaledRecord = (Array.isArray(__eqDeps.state.journal) ? __eqDeps.state.journal : [])
        .find((record) => String(record.id) === String(pos.id));
      const alreadyJournaled = Boolean(journaledRecord);
      const storedCloseRecord = canonicalClose.idempotent === true
        ? canonicalClose.position?.closeRecord
        : null;
      if (canonicalClose.idempotent === true) {
        if (storedCloseRecord) closeRecord = storedCloseRecord;
        else if (journaledRecord) closeRecord = journaledRecord;
        else {
          pos.closeInProgress = false;
          pos.closeSyncPending = true;
          (0, __eqDeps.saveRiskState)();
          (0, __eqDeps.showToast)('⚠️ Posição CLOSED sem closeRecord recuperável no ledger.', 'warn');
          return null;
        }
      }

      const finalNetValue = Number(closeRecord.netUsd);
      if (!alreadyJournaled) {
        if (!Number.isFinite(finalNetValue)) {
          pos.closeInProgress = false;
          pos.closeSyncPending = true;
          (0, __eqDeps.saveRiskState)();
          return null;
        }
        __eqDeps.state.risk.currentEquity = Number((__eqDeps.state.risk.currentEquity + finalNetValue).toFixed(2));
        if (finalNetValue < 0) __eqDeps.state.risk.consecutiveLosses += 1;
        else __eqDeps.state.risk.consecutiveLosses = 0;
        __eqDeps.state.journal.unshift(closeRecord);
      }

      const finalNetUsd = Number.isFinite(finalNetValue) ? finalNetValue : 0;
      __eqDeps.state.openPositions.splice(currentIdx, 1);
      (0, __eqDeps.saveRiskState)();
      (0, __eqDeps.renderRiskAndPaperBot)();
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-closed', { detail: { source: 'PAPER_TERMINAL', trade: closeRecord } }));
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', { detail: { source: 'PAPER_TERMINAL', symbol: pos.symbol } }));
      }
      (0, __eqDeps.showToast)('🏁 ' + pos.symbol + ' encerrado (' + (closeRecord.reason || reason) + '): ' + (finalNetUsd >= 0 ? '+' : '') + String.fromCharCode(36) + finalNetUsd.toFixed(2), finalNetUsd >= 0 ? 'success' : 'warn');
      return closeRecord;
    }

    function renderTradeDetails(t) {
      const fields = [
        ['Origem / pipeline', t.sourceLabel + ' / ' + t.sourcePipeline],
        ['Estratégia / bucket / subbot', t.strategyKey + ' / ' + (t.strategyBucket || '—') + ' / ' + (t.subBotId || '—')],
        ['Setup', t.strategy],
        ['Trap / resultado ML', (t.trapType || '—') + ' / ' + (t.mlOutcome || '—')],
        ['Signal ID', t.signalId || '—'],
        ['Ciclo / Score', (t.signalCycle === null ? '—' : t.signalCycle) + ' / ' + (t.signalScore === null ? '—' : t.signalScore) + (t.signalScoreThreshold === null ? '' : ' (mín. ' + t.signalScoreThreshold + ')')],
        ['OOS / trades / win rate backtest', t.signalStats ? (t.signalStats.oosNetPct === null ? '—' : pctPaper(t.signalStats.oosNetPct)) + ' / ' + (t.signalStats.totalExec === null ? '—' : t.signalStats.totalExec) + ' / ' + (t.signalStats.winRate === null ? '—' : pctPaper(t.signalStats.winRate)) : '—'],
        ['ML / veredito neural', (t.signalMlProb === null ? '—' : pctPaper(t.signalMlProb)) + ' / ' + (t.signalNeuralVerdict || '—')],
        ['Fase / estratégia', (t.phase || '—') + ' / ' + t.strategyKey],
        ['OI / RSI / TPS', t.signalMetrics ? [
          t.signalMetrics.oiTrend ?? t.signalMetrics.oiEff,
          t.signalMetrics.rsi ?? t.signalMetrics.rsi5,
          t.signalMetrics.tpsJumpRatio ?? t.signalMetrics.tpsRatio
        ].map(function (v) { return v === null || v === undefined ? '—' : String(v); }).join(' / ') : '—'],
        ['LSR / ATR / Distância base', t.signalMetrics ? [
          t.signalMetrics.lsr5,
          t.signalMetrics.atrPct,
          t.signalMetrics.distBaseAtr
        ].map(function (v) { return v === null || v === undefined ? '—' : String(v); }).join(' / ') : '—'],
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
        ['Auditoria / métricas do sinal', t.signalAudit ? JSON.stringify(t.signalAudit).slice(0, 900) : '—'],
        ['Vetores 8D / 16D', (t.vec8 ? JSON.stringify(t.vec8) : '—') + ' / ' + (t.vec16 ? JSON.stringify(t.vec16) : '—')],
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
        account.tradesToday + ' / ' + (account.maxTradesPerDay > 0 ? account.maxTradesPerDay : 'Ilimitado');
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
      const strategyFilter = __eqDeps.state.paperJournalStrategy || 'all';
      const sideFilter = __eqDeps.state.paperJournalSide || 'all';
      const outcomeFilter = __eqDeps.state.paperJournalOutcome || 'all';
      const allowedPageSizes = [8, 25, 50, 100, 200, 0];
      let pageSizeSelection = Number(__eqDeps.state.paperJournalPageSize);
      if (!allowedPageSizes.includes(pageSizeSelection)) pageSizeSelection = 25;
      const outcomeOf = function (t) {
        const value = t.netUsd !== null ? Number(t.netUsd) : (t.roePct !== null ? Number(t.roePct) : null);
        if (value === null || !Number.isFinite(value)) return 'unknown';
        const threshold = t.netUsd !== null ? 0.005 : 0.05;
        return value > threshold ? 'win' : (value < -threshold ? 'loss' : 'be');
      };
      const filtered = closed.filter(function (t) {
        const sourceOk = filter === 'all' ||
          (filter === 'cloud' && t.source === 'PAPER_CLOUD') ||
          (filter === 'radar' && t.source === 'PAPER_RADAR') ||
          (filter === 'terminal' && t.source === 'PAPER_TERMINAL');
        const strategyOk = strategyFilter === 'all' ||
          (strategyFilter === 'other' && !['E1', 'E2', 'E3'].includes(t.strategyKey)) ||
          t.strategyKey === strategyFilter;
        const sideOk = sideFilter === 'all' || t.side === sideFilter;
        const outcomeOk = outcomeFilter === 'all' || outcomeOf(t) === outcomeFilter;
        return sourceOk && strategyOk && sideOk && outcomeOk;
      });
      const pageSize = pageSizeSelection === 0 ? Math.max(1, filtered.length) : pageSizeSelection;
      const totalPages = pageSizeSelection === 0 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
      __eqDeps.state.paperJournalPage = Math.max(0, Math.min(Number(__eqDeps.state.paperJournalPage) || 0, totalPages - 1));
      const pageStart = __eqDeps.state.paperJournalPage * pageSize;
      const pageTrades = filtered.slice(pageStart, pageStart + pageSize);
      const pageFrom = filtered.length ? pageStart + 1 : 0;
      const pageTo = Math.min(filtered.length, pageStart + pageSize);
      const cloudCount = closed.filter(function (t) { return t.source === 'PAPER_CLOUD'; }).length;
      const radarCount = closed.filter(function (t) { return t.source === 'PAPER_RADAR'; }).length;
      const terminalCount = closed.filter(function (t) { return t.source === 'PAPER_TERMINAL'; }).length;
      const netLabel = account.netClosedUsd >= 0 ? '+' + moneyPaper(account.netClosedUsd) : '-' + moneyPaper(Math.abs(account.netClosedUsd));
      const summary = '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Conta consolidada</div><strong class="text-sm text-white">' + moneyPaper(account.equity) + '</strong><div class="text-[9px] text-[#8a8a95]">Patrimônio + local aberto: ' + moneyPaper(account.totalEquity) + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Fechadas / abertas locais</div><strong class="text-sm text-white">' + account.closedCount + ' / ' + account.openPositions.length + '</strong><div class="text-[9px] text-[#8a8a95]">Cloud: ' + cloudCount + ' · Radar: ' + radarCount + ' · Terminal: ' + terminalCount + '</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">Win rate por ROE/PnL</div><strong class="text-sm text-white">' + account.winRate.toFixed(1) + '%</strong><div class="text-[9px] text-[#8a8a95]">' + account.wins + ' ganhos · ' + account.losses + ' perdas · ' + account.breakevens + ' BE</div></div>' +
        '<div class="bg-terminal-950 rounded-lg border border-terminal-800 p-2"><div class="text-[9px] text-[#8a8a95]">PnL fechado em USD</div><strong class="text-sm ' + (account.netClosedUsd >= 0 ? 'sem-good' : 'sem-bad') + '">' + netLabel + '</strong><div class="text-[9px] text-[#8a8a95]">Profit factor USD: ' + (Number.isFinite(account.profitFactor) ? account.profitFactor.toFixed(2) : '∞') + ' · ' + account.knownUsdCount + ' auditáveis</div></div>' +
      '</div>';

      const selectClass = 'w-full px-2 py-1.5 rounded-lg bg-terminal-950 border border-terminal-700 text-[#e4e4e7]';
      const controls = '<div class="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-2 text-[10px]">' +
        '<label class="block text-[#8a8a95]">Origem<select id="eq-paper-journal-filter" aria-label="Filtrar origem" class="' + selectClass + '">' +
          '<option value="all" ' + (filter === 'all' ? 'selected' : '') + '>Todas (' + closed.length + ')</option>' +
          '<option value="cloud" ' + (filter === 'cloud' ? 'selected' : '') + '>Nuvem 24/7 (' + cloudCount + ')</option>' +
          '<option value="radar" ' + (filter === 'radar' ? 'selected' : '') + '>Paper Bot Radar (' + radarCount + ')</option>' +
          '<option value="terminal" ' + (filter === 'terminal' ? 'selected' : '') + '>Paper Terminal (' + terminalCount + ')</option>' +
        '</select></label>' +
        '<label class="block text-[#8a8a95]">Estratégia<select id="eq-paper-journal-strategy" aria-label="Filtrar estratégia" class="' + selectClass + '">' +
          '<option value="all" ' + (strategyFilter === 'all' ? 'selected' : '') + '>E1 + E2 + E3</option>' +
          '<option value="E1" ' + (strategyFilter === 'E1' ? 'selected' : '') + '>E1 · Começo da onda</option>' +
          '<option value="E2" ' + (strategyFilter === 'E2' ? 'selected' : '') + '>E2 · Pullback</option>' +
          '<option value="E3" ' + (strategyFilter === 'E3' ? 'selected' : '') + '>E3 · Segunda onda</option>' +
          '<option value="other" ' + (strategyFilter === 'other' ? 'selected' : '') + '>Outros / sem chave</option>' +
        '</select></label>' +
        '<label class="block text-[#8a8a95]">Lado<select id="eq-paper-journal-side" aria-label="Filtrar lado" class="' + selectClass + '">' +
          '<option value="all" ' + (sideFilter === 'all' ? 'selected' : '') + '>LONG + SHORT</option>' +
          '<option value="LONG" ' + (sideFilter === 'LONG' ? 'selected' : '') + '>LONG</option>' +
          '<option value="SHORT" ' + (sideFilter === 'SHORT' ? 'selected' : '') + '>SHORT</option>' +
        '</select></label>' +
        '<label class="block text-[#8a8a95]">Resultado<select id="eq-paper-journal-outcome" aria-label="Filtrar resultado" class="' + selectClass + '">' +
          '<option value="all" ' + (outcomeFilter === 'all' ? 'selected' : '') + '>Todos</option>' +
          '<option value="win" ' + (outcomeFilter === 'win' ? 'selected' : '') + '>Gains</option>' +
          '<option value="loss" ' + (outcomeFilter === 'loss' ? 'selected' : '') + '>Losses</option>' +
          '<option value="be" ' + (outcomeFilter === 'be' ? 'selected' : '') + '>Breakeven</option>' +
          '<option value="unknown" ' + (outcomeFilter === 'unknown' ? 'selected' : '') + '>Sem resultado</option>' +
        '</select></label>' +
        '<label class="block text-[#8a8a95]">Mostrar por página<select id="eq-paper-journal-size" aria-label="Quantidade de operações" class="' + selectClass + '">' +
          '<option value="8" ' + (pageSizeSelection === 8 ? 'selected' : '') + '>8</option>' +
          '<option value="25" ' + (pageSizeSelection === 25 ? 'selected' : '') + '>25</option>' +
          '<option value="50" ' + (pageSizeSelection === 50 ? 'selected' : '') + '>50</option>' +
          '<option value="100" ' + (pageSizeSelection === 100 ? 'selected' : '') + '>100</option>' +
          '<option value="200" ' + (pageSizeSelection === 200 ? 'selected' : '') + '>200</option>' +
          '<option value="0" ' + (pageSizeSelection === 0 ? 'selected' : '') + '>Todas (' + filtered.length + ')</option>' +
        '</select></label>' +
      '</div>' +
      '<div class="flex flex-wrap items-center justify-between gap-2 mb-2 text-[10px]">' +
        '<span class="text-[#8a8a95]">' + (filtered.length ? ('Página ' + ( __eqDeps.state.paperJournalPage + 1) + '/' + totalPages + ' · ' + pageFrom + '–' + pageTo + ' de ' + filtered.length) : '0 operações para os filtros selecionados') + '</span>' +
        '<div class="flex items-center gap-2">' +
          '<button id="eq-paper-journal-export" type="button" class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950">Exportar CSV completo</button>' +
          '<button id="eq-paper-journal-prev" type="button" ' + (__eqDeps.state.paperJournalPage <= 0 || pageSizeSelection === 0 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">‹</button>' +
          '<button id="eq-paper-journal-next" type="button" ' + (__eqDeps.state.paperJournalPage >= totalPages - 1 || pageSizeSelection === 0 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-terminal-700 bg-terminal-950 disabled:opacity-30">›</button>' +
        '</div>' +
      '</div>' +
      '<div class="text-[9px] text-[#8a8a95] mb-2">Cloud Worker: ROE, MFE/MAE e auditoria do sinal são preservados. PnL em USD aparece apenas quando o ledger original registra valores suficientes; não estimamos dólares ausentes.</div>';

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
          '<td class="py-2 px-2 min-w-[150px]"><span class="' + (t.side === 'LONG' ? 'sem-good' : 'sem-bad') + '">' + t.side + '</span><div class="text-[9px] text-[#a1a1aa]">' + escapePaperHtml(t.strategyKey) + ' · ' + escapePaperHtml(t.subBotId || '—') + ' · ' + escapePaperHtml(t.tf) + '</div><div class="text-[9px] text-[#d4d4d8]">' + escapePaperHtml(t.strategy) + '</div><div class="text-[9px] text-[#8a8a95]">' + escapePaperHtml(t.reason) + '</div></td>' +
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
      const bindJournalSelect = function (id, key, fallback) {
        const el = document.getElementById(id);
        if (el) el.onchange = function () {
          __eqDeps.state[key] = el.value || fallback;
          __eqDeps.state.paperJournalPage = 0;
          renderRiskAndPaperBot();
        };
      };
      bindJournalSelect('eq-paper-journal-filter', 'paperJournalFilter', 'all');
      bindJournalSelect('eq-paper-journal-strategy', 'paperJournalStrategy', 'all');
      bindJournalSelect('eq-paper-journal-side', 'paperJournalSide', 'all');
      bindJournalSelect('eq-paper-journal-outcome', 'paperJournalOutcome', 'all');
      bindJournalSelect('eq-paper-journal-size', 'paperJournalPageSize', '25');
      const prev = document.getElementById('eq-paper-journal-prev');
      if (prev) prev.onclick = function () { __eqDeps.state.paperJournalPage = Math.max(0, __eqDeps.state.paperJournalPage - 1); renderRiskAndPaperBot(); };
      const next = document.getElementById('eq-paper-journal-next');
      if (next) next.onclick = function () { __eqDeps.state.paperJournalPage += 1; renderRiskAndPaperBot(); };
      const exportBtn = document.getElementById('eq-paper-journal-export');
      if (exportBtn) exportBtn.onclick = function () {
        if (typeof root.exportUnifiedPaperAccountCsv === 'function') root.exportUnifiedPaperAccountCsv();
      };

      document.querySelectorAll('[data-paper-account-close]').forEach(function (button) {
        button.onclick = async function () {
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
            await api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
          } else {
            if (typeof window.closePaperPositionManual === 'function') await window.closePaperPositionManual(id);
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
      const headers = ['ID', 'Origem', 'Pipeline', 'Signal ID', 'Ciclo Sinal', 'Score Sinal', 'Score Mínimo', 'ML %', 'OOS Net %', 'Backtest Trades', 'Backtest Win Rate %', 'Neural Verdict', 'Data abertura', 'Data fechamento', 'Ativo', 'TF', 'Lado', 'Alavancagem', 'Setup', 'Strategy Key', 'Strategy Bucket', 'Subbot', 'Trap', 'ML Outcome', 'Entrada', 'Saída', 'Stop inicial', 'Stop final', 'Liq1', 'Liq2', 'Surf', 'Qtd', 'Notional', 'Margem', 'Gross USD', 'Taxas USD', 'Net USD', 'ROE %', 'MFE %', 'MAE %', 'Parciais', 'Motivo', 'Telegram', 'Telegram Message ID', 'OI Trend', 'RSI', 'TPS Ratio', 'Signal Metrics JSON', 'Signal Audit JSON', 'Vec8 JSON', 'Vec16 JSON', 'Realized USD', 'Parciais JSON', 'Conciliação Net-(Gross-Taxas) USD', 'Vec16 Schema', 'ML Decisão ms', 'ML Evento', 'ML Contexto JSON', 'ML Agentes JSON'];
      const csv = function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; };
      const reconciliationDelta = function (trade) {
        const raw = [trade.grossUsd, trade.feesUsd, trade.netUsd];
        if (raw.some(function (value) { return value === null || value === undefined || value === ''; })) return '';
        const values = raw.map(Number);
        if (!values.every(Number.isFinite)) return '';
        return Number((values[2] - (values[0] - values[1])).toFixed(6));
      };
      const lines = account.closedTrades.map(function (t) {
        return [
          t.id, t.sourceLabel, t.sourcePipeline, t.signalId, t.signalCycle, t.signalScore, t.signalScoreThreshold,
          t.signalMlProb, t.signalStats?.oosNetPct, t.signalStats?.totalExec, t.signalStats?.winRate,
          t.signalNeuralVerdict, t.openedAt, t.closedAt, t.symbol, t.tf, t.side, t.leverage, t.strategy,
          t.strategyKey, t.strategyBucket, t.subBotId, t.trapType, t.mlOutcome,
          t.entry, t.exit, t.initialStop, t.finalStop, t.liq1, t.liq2, t.target, t.qtyInitial,
          t.notional, t.margin, t.grossUsd, t.feesUsd, t.netUsd, t.roePct, t.mfePct, t.maePct,
          t.partialCount, t.reason, t.telegramEntryStatus, t.telegramMessageId,
          t.signalMetrics?.oiTrend ?? t.signalMetrics?.oiEff, t.signalMetrics?.rsi ?? t.signalMetrics?.rsi5, t.signalMetrics?.tpsJumpRatio ?? t.signalMetrics?.tpsRatio,
          t.signalMetrics ? JSON.stringify(t.signalMetrics) : '', t.signalAudit ? JSON.stringify(t.signalAudit) : '',
          t.vec8 ? JSON.stringify(t.vec8) : '', t.vec16 ? JSON.stringify(t.vec16) : '',
          t.realizedUsd, Array.isArray(t.partials) ? JSON.stringify(t.partials) : '', reconciliationDelta(t),
          t.mlEntryV3?.schema, t.mlEntryV3?.asOfMs, t.mlEntryV3?.eventId,
          t.mlEntryV3?.context ? JSON.stringify(t.mlEntryV3.context) : '',
          t.mlEntryV3?.prediction ? JSON.stringify(t.mlEntryV3.prediction) : ''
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
    root.closeUnifiedPaperPosition = async function (id, source) {
      if (source === 'PAPER_RADAR') {
        const api = root.EncryptosPaperTelegram;
        const runtime = api && typeof api.getState === 'function' ? api.getState() : null;
        const pos = runtime && Array.isArray(runtime.openPositions) ? runtime.openPositions.find(function (p) { return String(p.id) === String(id); }) : null;
        if (pos && api && typeof api.closePaperPosition === 'function') return await api.closePaperPosition(id, pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
        return null;
      }
      const pos = __eqDeps.state.openPositions.find(function (p) { return String(p.id) === String(id); });
      if (pos) return await closePaperPosition(pos, __eqDeps.state.livePrices[pos.symbol] || pos.lastPrice || pos.entry, 'FECHAMENTO MANUAL PELO PAINEL');
      return null;
    };

    if (typeof root.addEventListener === 'function') {
      ['eq5:paperbot-opened', 'eq5:paperbot-closed', 'eq5:paperbot-account-updated', 'eq5:cloud-paper-history-updated'].forEach(function (eventName) {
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

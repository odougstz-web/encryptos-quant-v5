(function () {
    'use strict';
    // Os módulos compartilham apenas as dependências desta tela.
    const __backtestDeps = {
      get PAGE_SIZE() { return PAGE_SIZE; }, set PAGE_SIZE(value) { PAGE_SIZE = value; },
      get RISK_STORE_KEY() { return RISK_STORE_KEY; }, set RISK_STORE_KEY(value) { RISK_STORE_KEY = value; },
      get SKIP_META_KEYS() { return SKIP_META_KEYS; }, set SKIP_META_KEYS(value) { SKIP_META_KEYS = value; },
      get STATE() { return STATE; }, set STATE(value) { STATE = value; },
      get TERMINAL_DB_NAME() { return TERMINAL_DB_NAME; }, set TERMINAL_DB_NAME(value) { TERMINAL_DB_NAME = value; },
      get applyScannerBucketToInput() { return applyScannerBucketToInput; }, set applyScannerBucketToInput(value) { applyScannerBucketToInput = value; },
      get bindEvents() { return bindEvents; }, set bindEvents(value) { bindEvents = value; },
      get cleanSeries() { return cleanSeries; }, set cleanSeries(value) { cleanSeries = value; },
      get copyTextSafe() { return copyTextSafe; }, set copyTextSafe(value) { copyTextSafe = value; },
      get evaluateSingleSymbolInBatch() { return evaluateSingleSymbolInBatch; }, set evaluateSingleSymbolInBatch(value) { evaluateSingleSymbolInBatch = value; },
      get exportUnifiedRankingCsv() { return exportUnifiedRankingCsv; }, set exportUnifiedRankingCsv(value) { exportUnifiedRankingCsv = value; },
      get fetchBinanceLiveTopVolume() { return fetchBinanceLiveTopVolume; }, set fetchBinanceLiveTopVolume(value) { fetchBinanceLiveTopVolume = value; },
      get fetchJson() { return fetchJson; }, set fetchJson(value) { fetchJson = value; },
      get fmtPrice() { return fmtPrice; }, set fmtPrice(value) { fmtPrice = value; },
      get fmtSigned() { return fmtSigned; }, set fmtSigned(value) { fmtSigned = value; },
      get formatRangeBadge() { return formatRangeBadge; }, set formatRangeBadge(value) { formatRangeBadge = value; },
      get getFilteredAndSortedResults() { return getFilteredAndSortedResults; }, set getFilteredAndSortedResults(value) { getFilteredAndSortedResults = value; },
      get handleCloudButtonClick() { return handleCloudButtonClick; }, set handleCloudButtonClick(value) { handleCloudButtonClick = value; },
      get hydrateFromCloud15sOrIndexedDb() { return hydrateFromCloud15sOrIndexedDb; }, set hydrateFromCloud15sOrIndexedDb(value) { hydrateFromCloud15sOrIndexedDb = value; },
      get ingestScannerPayload() { return ingestScannerPayload; }, set ingestScannerPayload(value) { ingestScannerPayload = value; },
      get lastVal() { return lastVal; }, set lastVal(value) { lastVal = value; },
      get mapKline() { return mapKline; }, set mapKline(value) { mapKline = value; },
      get normSym() { return normSym; }, set normSym(value) { normSym = value; },
      get openFallbackCloudSyncModal() { return openFallbackCloudSyncModal; }, set openFallbackCloudSyncModal(value) { openFallbackCloudSyncModal = value; },
      get openTradeAuditModal() { return openTradeAuditModal; }, set openTradeAuditModal(value) { openTradeAuditModal = value; },
      get pickBestMatchingStrategy() { return pickBestMatchingStrategy; }, set pickBestMatchingStrategy(value) { pickBestMatchingStrategy = value; },
      get readSnapshotsFromTerminalIndexedDB() { return readSnapshotsFromTerminalIndexedDB; }, set readSnapshotsFromTerminalIndexedDB(value) { readSnapshotsFromTerminalIndexedDB = value; },
      get refreshVaultAndMasterUI() { return refreshVaultAndMasterUI; }, set refreshVaultAndMasterUI(value) { refreshVaultAndMasterUI = value; },
      get renderBasketPreviewChips() { return renderBasketPreviewChips; }, set renderBasketPreviewChips(value) { renderBasketPreviewChips = value; },
      get renderBatchKpis() { return renderBatchKpis; }, set renderBatchKpis(value) { renderBatchKpis = value; },
      get renderEquityCurveCanvas() { return renderEquityCurveCanvas; }, set renderEquityCurveCanvas(value) { renderEquityCurveCanvas = value; },
      get renderModalTradesList() { return renderModalTradesList; }, set renderModalTradesList(value) { renderModalTradesList = value; },
      get renderResultsViews() { return renderResultsViews; }, set renderResultsViews(value) { renderResultsViews = value; },
      get renderVaultModalList() { return renderVaultModalList; }, set renderVaultModalList(value) { renderVaultModalList = value; },
      get runBatchBacktest() { return runBatchBacktest; }, set runBatchBacktest(value) { runBatchBacktest = value; },
      get runDnaRefinementForActiveModalCoin() { return runDnaRefinementForActiveModalCoin; }, set runDnaRefinementForActiveModalCoin(value) { runDnaRefinementForActiveModalCoin = value; },
      get salvageBrokenJson() { return salvageBrokenJson; }, set salvageBrokenJson(value) { salvageBrokenJson = value; },
      get scoreScannerAsset() { return scoreScannerAsset; }, set scoreScannerAsset(value) { scoreScannerAsset = value; },
      get scoreToneBadge() { return scoreToneBadge; }, set scoreToneBadge(value) { scoreToneBadge = value; },
      get sendOrderToPaperBotBridge() { return sendOrderToPaperBotBridge; }, set sendOrderToPaperBotBridge(value) { sendOrderToPaperBotBridge = value; },
      get showToast() { return showToast; }, set showToast(value) { showToast = value; },
      get signedToneText() { return signedToneText; }, set signedToneText(value) { signedToneText = value; },
      get syncCapitalFromPaperBot() { return syncCapitalFromPaperBot; }, set syncCapitalFromPaperBot(value) { syncCapitalFromPaperBot = value; },
      get syncLiveFundingMap() { return syncLiveFundingMap; }, set syncLiveFundingMap(value) { syncLiveFundingMap = value; },
      get syncRiskSummaryBar() { return syncRiskSummaryBar; }, set syncRiskSummaryBar(value) { syncRiskSummaryBar = value; },
      get updateScannerHeaderAndKpis() { return updateScannerHeaderAndKpis; }, set updateScannerHeaderAndKpis(value) { updateScannerHeaderAndKpis = value; },
      get winRateToneText() { return winRateToneText; }, set winRateToneText(value) { winRateToneText = value; }
    };
    let { signedToneText, winRateToneText, scoreToneBadge, showToast, normSym, fmtPrice, fmtSigned, copyTextSafe, fetchJson } = window.EncryptosParts.backtestFormat(__backtestDeps);
    let { syncRiskSummaryBar, syncCapitalFromPaperBot, cleanSeries, lastVal, salvageBrokenJson, scoreScannerAsset, readSnapshotsFromTerminalIndexedDB, ingestScannerPayload } = window.EncryptosParts.backtestData(__backtestDeps);
    let { updateScannerHeaderAndKpis, renderBasketPreviewChips, applyScannerBucketToInput } = window.EncryptosParts.backtestScanner(__backtestDeps);
    let { fetchBinanceLiveTopVolume, syncLiveFundingMap, mapKline } = window.EncryptosParts.backtestMarket(__backtestDeps);
    let { refreshVaultAndMasterUI, renderVaultModalList, pickBestMatchingStrategy, evaluateSingleSymbolInBatch, runBatchBacktest } = window.EncryptosParts.backtestRunner(__backtestDeps);
    let { renderBatchKpis, renderEquityCurveCanvas, getFilteredAndSortedResults, formatRangeBadge } = window.EncryptosParts.backtestResults1(__backtestDeps);
    let { renderResultsViews } = window.EncryptosParts.backtestResults2(__backtestDeps);
    let { openTradeAuditModal, renderModalTradesList, runDnaRefinementForActiveModalCoin, sendOrderToPaperBotBridge, exportUnifiedRankingCsv } = window.EncryptosParts.backtestAudit(__backtestDeps);
    let { openFallbackCloudSyncModal, handleCloudButtonClick, hydrateFromCloud15sOrIndexedDb } = window.EncryptosParts.backtestCloud(__backtestDeps);
    let { bindEvents, boot } = window.EncryptosParts.backtestEvents(__backtestDeps);


    /* =====================================================================
     * 1. FALLBACK SEGURO CASO ./js/strategy/backtest-engine.js NÃO CARREGUE NO PREVIEW
     * ===================================================================== */
    if (!window.EncryptosBacktestEngine) {
      window.EncryptosBacktestEngine = (function () {
        const normSym = (r) => {
          let s = String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
          return s || 'BTCUSDT';
        };
        const fmtPrice = (p) => (!Number.isFinite(p) || p <= 0 ? '--' : p >= 100 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p.toFixed(5));
        const calcEma = (vals, per) => {
          const k = 2 / (per + 1), out = [];
          let e = vals[0] || 0;
          for (let i = 0; i < vals.length; i++) { e = i === 0 ? vals[i] : vals[i] * k + e * (1 - k); out.push(e); }
          return out;
        };
        return {
          VERSION: '3.9.5-preview',
          loadSavedDnaSpecs() { try { return JSON.parse(localStorage.getItem('eq_tv_saved_dna_v1') || '[]'); } catch (_) { return []; } },
          saveStrategyToVault(st) { return { ok: true, spec: st, list: this.loadSavedDnaSpecs() }; },
          deleteStrategyFromVault() { return []; },
          getGlobalPanelStrategy() { try { return JSON.parse(localStorage.getItem('eq_active_panel_strategy_v1') || 'null'); } catch (_) { return null; } },
          setGlobalPanelStrategy(st) { try { localStorage.setItem('eq_active_panel_strategy_v1', JSON.stringify(st)); } catch (_) {} return st; },
          clearGlobalPanelStrategy() { try { localStorage.removeItem('eq_active_panel_strategy_v1'); } catch (_) {} return true; },
          exportVaultJson() { return JSON.stringify({ strategies: this.loadSavedDnaSpecs() }, null, 2); },
          importVaultJson() { return { ok: false, count: 0 }; },
          refineStrategyDna() { return { ok: false, reason: 'Carregue js/strategy/backtest-engine.js completo para usar o Refinador DNA.' }; },
          runFullOptimization(ctx) {
            const c = ctx.candles || [];
            if (c.length < 35) return { ok: false, reason: 'Velas insuficientes' };
            const cfg = ctx.config || {};
            const lev = Math.max(1, Number(cfg.leverage) || 1);
            const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
            const bePct = Number(cfg.beTriggerPct ?? 0);
            const closes = c.map((x) => x.close);
            const e9 = calcEma(closes, 9), e21 = calcEma(closes, 21);
            const oosIdx = Math.floor(c.length * 0.70);
            const signals = [], equityCurve = [];
            let wins = 0, losses = 0, scratches = 0, net = 0, oosNet = 0, eq = 0, peak = 0, maxDd = 0, maxWave = 0, lastExit = 18;
            for (let i = 20; i < c.length - 2; i++) {
              if (i < lastExit + 2) continue;
              const cur = c[i];
              const w10 = c.slice(i - 10, i), w32 = c.slice(Math.max(0, i - 32), i);
              const boxHigh = Math.max(...w10.map((x) => x.high)), boxLow = Math.min(...w10.map((x) => x.low));
              const span32 = Math.max(1e-9, Math.max(...w32.map((x) => x.high)) - Math.min(...w32.map((x) => x.low)));
              const coiled = (boxHigh - boxLow) / span32 <= 0.48;
              const avgVol = w10.reduce((s, x) => s + x.volume, 0) / w10.length;
              if (!(coiled && cur.close > boxHigh && cur.close > cur.open && e9[i] >= e21[i] * 0.999 && cur.volume >= avgVol * 1.15)) continue;
              const entry = cur.close;
              const risk = stopMode === 'MARGIN_100'
                ? entry * Math.min(0.95, (100 / lev) / 100)
                : stopMode === 'FIXED_PCT'
                  ? entry * Math.max(0.004, Math.min(0.95, (Number(cfg.stopFixedPct) || 5) / 100))
                  : Math.max(entry * 0.004, Math.min(entry * 0.022, entry - Math.min(cur.low, (boxHigh + boxLow) / 2)));
              const stop = Math.max(entry * 0.01, entry - risk);
              const liq1 = bePct > 0 ? entry * (1 + bePct / 100) : entry + Math.max(entry * 0.018, risk * 1.55);
              const liq2 = Math.max(liq1 * 1.05, entry * 1.09), target = Math.max(liq2 * 1.12, entry * 1.24);
              let outcome = 'LOSS', rawPct = -((risk / entry) * 100) - 0.15, exitIdx = i + 1, hitBe = false;
              for (let k = i + 1; k < Math.min(c.length, i + 95); k++) {
                if (c[k].low <= (hitBe ? entry * 1.0018 : stop)) {
                  exitIdx = k;
                  if (hitBe) { outcome = 'BE'; rawPct = ((liq1 - entry) / entry) * 15 + 0.05 - 0.15; }
                  break;
                }
                if (bePct >= 0 && !hitBe && c[k].high >= liq1) hitBe = true;
                if (c[k].high >= liq2) { outcome = 'WIN'; rawPct = ((liq2 - entry) / entry) * 100 - 0.15; exitIdx = k; break; }
              }
              lastExit = exitIdx;
              const resPct = Number(Math.max(-100, rawPct * lev).toFixed(2));
              if (outcome === 'WIN') { wins++; if (resPct > maxWave) maxWave = resPct; }
              else if (outcome === 'BE') scratches++;
              else losses++;
              net = Number((net + resPct).toFixed(2));
              if (i >= oosIdx) oosNet = Number((oosNet + resPct).toFixed(2));
              eq = Number((eq + resPct).toFixed(2));
              if (eq > peak) peak = eq;
              if (peak - eq > maxDd) maxDd = peak - eq;
              equityCurve.push({ time: c[exitIdx].time, equityPct: eq });
              signals.push({ time: cur.time, exitTime: c[exitIdx].time, inOutSample: i >= oosIdx ? 'OOS' : 'IS', side: 'LONG', setupTag: 'BOX➔🚀', entry, stop, liq1, liq2, target, leverage: lev, outcome, resultPct: resPct });
            }
            const tot = wins + losses;
            const winRate = tot ? Math.round((wins / tot) * 100) : 0;
            const last = c[c.length - 1], last10 = c.slice(-11, -1);
            const lHigh = Math.max(...last10.map((x) => x.high)), lLow = Math.min(...last10.map((x) => x.low));
            const inBox = last.close <= lHigh && last.close >= lLow && ((lHigh - lLow) / lLow) < 0.022;
            const best = {
              id: 'PREVIEW_SNIPER_V35',
              strategy: { name: '🎯 Mestre v3.5 (Limpeza + Decisão)', stopLabel: stopMode === 'MARGIN_100' ? `100% (${lev}x)` : 'Runner', ruleId: 'IGN_SNIPER_COMPLETE_V35', riskPid: 'SURF_MEGA_RUNNER' },
              signals, equityCurve,
              stats: { wins, losses, scratches, totalExec: tot + scratches, winRate, oosNetPct: oosNet, netReturnPct: net, maxWavePct: maxWave, maxDrawdownPct: Number(maxDd.toFixed(2)), profitFactor: losses ? Number((Math.max(0.2, wins * 2.3) / losses).toFixed(2)) : 3.4, leverage: lev, rankScore: Number((net * 1.4 + winRate * 0.5).toFixed(1)) }
            };
            const stopP = stopMode === 'MARGIN_100' ? last.close * (1 - Math.min(0.95, 1 / lev)) : lLow * 0.998;
            const liq1P = bePct > 0 ? last.close * (1 + bePct / 100) : last.close * 1.018;
            const plan = { side: 'LONG', entry: last.close, stop: stopP, liq1: liq1P, liq1Label: bePct > 0 ? `+${bePct}% BE` : '1.55R BE', liq2: Math.max(liq1P * 1.05, last.close * 1.09), target: Math.max(liq1P * 1.15, last.close * 1.22), leverage: lev, stopMode };
            return {
              ok: true, symbol: normSym(ctx.symbol), tf: ctx.tf, features: c, strategies: [best], best,
              liveStatus: {
                strategyName: best.strategy.name,
                scoreLong: e9[e9.length - 1] >= e21[e21.length - 1] ? 76 : 58,
                directTrigger: !inBox && last.close > lHigh,
                decisionZone: { phase: inBox ? 'IN_DECISION_BOX' : 'TESTING_BORDER', label: inBox ? '📦 REGIÃO DECISÃO' : '🎯 Monitorando', inBox, boxHigh: lHigh, boxLow: lLow, coilBars: 5, maxRangeLvl: 4 },
                livePlan: (!inBox && last.close > lHigh) ? plan : null,
                tacticalPlan: plan,
                pillars: { p1: 20, p2: 19, p3: 18, p4: 19 },
                reasons: ['Saída da Região de Decisão']
              }
            };
          },
          calculateDeterministicOrder(plan, symbol, tf, cap = 10000) {
            const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * 0.0015;
            const rawQ = (cap * 0.005) / Math.max(1e-9, unitRisk);
            const qty = plan.entry >= 100 ? Number(rawQ.toFixed(3)) : plan.entry >= 1 ? Number(rawQ.toFixed(2)) : Math.round(rawQ);
            const payload = { symbol: normSym(symbol), tf, side: plan.side || 'LONG', entry: plan.entry, stop: plan.stop, liq1: plan.liq1, liq2: plan.liq2, target: plan.target, leverage: plan.leverage || 1, qty, ts: Date.now() };
            try { localStorage.setItem('eq5_pending_4d_order', JSON.stringify(payload)); } catch (_) {}
            return { payload, qtyFmt: String(qty), text: `🚀 ORDEM ${payload.symbol} (${payload.side} • ${payload.leverage}x) | Q: ${qty} | Ent: $${fmtPrice(plan.entry)} | Stop: $${fmtPrice(plan.stop)} | BE: $${fmtPrice(plan.liq1)} | Surf: $${fmtPrice(plan.target)}` };
          }
        };
      })();
    }

    /* =====================================================================
     * 2. ESTADO CENTRAL & ESCALA SEMÂNTICA 5 NÍVEIS
     * ===================================================================== */
    const TERMINAL_DB_NAME = 'EncryptosQuantTerminalDB_v5';
    const RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
    const PAGE_SIZE = 25;
    const SKIP_META_KEYS = new Set([
      'mode', 'manifest', 'timestamp', 'version', 'exchange', 'limit', 'scope', 'setup',
      'generated_at', 'generatedat', 'count', 'total', 'columns', 'schema', 'meta',
      'metadata', 'status', 'ok', 'source', 'coincount', 'format', 'ts', 'updatediso'
    ]);

    const STATE = {
      eassetsRawMap: {},
      scannerAssets: [],
      scannerBySym: {},
      prevSummaryMap: {},
      timelineMap: {},
      liveFundingMap: {},
      scannerSource: 'Lista Base Líquida',
      activeBucket: 'ignition',
      basketLocked: false,
      userEditedSymbols: false,

      tf: '15m',
      limit: 500,
      mode: 'IGNITION_LONG',
      ruleLock: 'AUTO',
      surfLock: 'AUTO',
      leverage: 10,
      stopMode: 'MARGIN_100',
      stopFixedPct: 5,
      beTriggerPct: 5,
      capitalUsd: 10000,
      concurrency: 3,
      running: false,
      abortFlag: false,

      results: [],
      featuresBySym: {},
      ctxBySym: {},
      activeAuditSym: null,
      lastDnaCandidate: null,
      selectedCurveSym: null,
      renderedCurvePts: [],
      resultFilter: 'ALL',
      searchQuery: '',
      sortBy: 'rankScore',
      page: 1
    };

    

    

    

    

    

    

    

    

    

    

    

    /* =====================================================================
     * 3. SCANNER & INGESTÃO CLOUD 15S / INDEXEDDB
     * ===================================================================== */
    

    

    

    

    

    

    

    

    

    

    

    

    /* =====================================================================
     * 4. COFRE & EXECUÇÃO PARALELA DO BACKTEST COM ALAVANCAGEM/STOP/BE
     * ===================================================================== */
    

    

    

    

    

    /* =====================================================================
     * 5. KPIs & CURVA DE PATRIMÔNIO EM PRETO/CINZA + SEMÂNTICA
     * ===================================================================== */
    

    

    /* =====================================================================
     * 6. TABELA DESKTOP & CARDS MOBILE
     * ===================================================================== */
    

    

    

    /* =====================================================================
     * 7. MODAL AUDITORIA + DNA + CLOUD FALLBACK + EVENTOS
     * ===================================================================== */
    

    

    

    

    

    

    

    

    

    

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  })();
  
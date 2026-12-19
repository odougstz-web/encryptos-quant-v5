(function () {
    'use strict';
    // Os módulos compartilham apenas as dependências desta tela.
    const __legacyDeps = {
      get PAGE_SIZE() { return PAGE_SIZE; }, set PAGE_SIZE(value) { PAGE_SIZE = value; },
      get RISK_STORE_KEY() { return RISK_STORE_KEY; }, set RISK_STORE_KEY(value) { RISK_STORE_KEY = value; },
      get SKIP_META_KEYS() { return SKIP_META_KEYS; }, set SKIP_META_KEYS(value) { SKIP_META_KEYS = value; },
      get STATE() { return STATE; }, set STATE(value) { STATE = value; },
      get TERMINAL_DB_NAME() { return TERMINAL_DB_NAME; }, set TERMINAL_DB_NAME(value) { TERMINAL_DB_NAME = value; },
      get applyScannerBucketToInput() { return applyScannerBucketToInput; }, set applyScannerBucketToInput(value) { applyScannerBucketToInput = value; },
      get bindEvents() { return bindEvents; }, set bindEvents(value) { bindEvents = value; },
      get cleanSeries() { return cleanSeries; }, set cleanSeries(value) { cleanSeries = value; },
      get copyTextSafe() { return copyTextSafe; }, set copyTextSafe(value) { copyTextSafe = value; },
      get downloadCsvFile() { return downloadCsvFile; }, set downloadCsvFile(value) { downloadCsvFile = value; },
      get evaluateSingleSymbolInBatch() { return evaluateSingleSymbolInBatch; }, set evaluateSingleSymbolInBatch(value) { evaluateSingleSymbolInBatch = value; },
      get exportAllBatchTradesCsv() { return exportAllBatchTradesCsv; }, set exportAllBatchTradesCsv(value) { exportAllBatchTradesCsv = value; },
      get exportUnifiedRankingCsv() { return exportUnifiedRankingCsv; }, set exportUnifiedRankingCsv(value) { exportUnifiedRankingCsv = value; },
      get fetchBinanceLiveTopVolume() { return fetchBinanceLiveTopVolume; }, set fetchBinanceLiveTopVolume(value) { fetchBinanceLiveTopVolume = value; },
      get fetchJson() { return fetchJson; }, set fetchJson(value) { fetchJson = value; },
      get fmtPrice() { return fmtPrice; }, set fmtPrice(value) { fmtPrice = value; },
      get fmtSigned() { return fmtSigned; }, set fmtSigned(value) { fmtSigned = value; },
      get formatRangeBadge() { return formatRangeBadge; }, set formatRangeBadge(value) { formatRangeBadge = value; },
      get getFilteredAndSortedResults() { return getFilteredAndSortedResults; }, set getFilteredAndSortedResults(value) { getFilteredAndSortedResults = value; },
      get handleCloudButtonClick() { return handleCloudButtonClick; }, set handleCloudButtonClick(value) { handleCloudButtonClick = value; },
      get handleFileSelect() { return handleFileSelect; }, set handleFileSelect(value) { handleFileSelect = value; },
      get handleOneTapPaste() { return handleOneTapPaste; }, set handleOneTapPaste(value) { handleOneTapPaste = value; },
      get hydrateFromCloud15sOrIndexedDb() { return hydrateFromCloud15sOrIndexedDb; }, set hydrateFromCloud15sOrIndexedDb(value) { hydrateFromCloud15sOrIndexedDb = value; },
      get ingestScannerPayload() { return ingestScannerPayload; }, set ingestScannerPayload(value) { ingestScannerPayload = value; },
      get lastVal() { return lastVal; }, set lastVal(value) { lastVal = value; },
      get mapKline() { return mapKline; }, set mapKline(value) { mapKline = value; },
      get normSym() { return normSym; }, set normSym(value) { normSym = value; },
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
      get sendOrderToPaperBotBridge() { return sendOrderToPaperBotBridge; }, set sendOrderToPaperBotBridge(value) { sendOrderToPaperBotBridge = value; },
      get showToast() { return showToast; }, set showToast(value) { showToast = value; },
      get syncCapitalFromPaperBot() { return syncCapitalFromPaperBot; }, set syncCapitalFromPaperBot(value) { syncCapitalFromPaperBot = value; },
      get syncLiveFundingMap() { return syncLiveFundingMap; }, set syncLiveFundingMap(value) { syncLiveFundingMap = value; },
      get updateScannerHeaderAndKpis() { return updateScannerHeaderAndKpis; }, set updateScannerHeaderAndKpis(value) { updateScannerHeaderAndKpis = value; }
    };
    let { showToast, normSym, fmtPrice, fmtSigned, copyTextSafe, fetchJson } = window.EncryptosParts.backtestLegacyFormat(__legacyDeps);
    let { syncCapitalFromPaperBot, cleanSeries, lastVal, salvageBrokenJson, scoreScannerAsset, readSnapshotsFromTerminalIndexedDB } = window.EncryptosParts.backtestLegacyData1(__legacyDeps);
    let { ingestScannerPayload } = window.EncryptosParts.backtestLegacyData2(__legacyDeps);
    let { updateScannerHeaderAndKpis, renderBasketPreviewChips, applyScannerBucketToInput } = window.EncryptosParts.backtestLegacyScanner(__legacyDeps);
    let { fetchBinanceLiveTopVolume, syncLiveFundingMap, mapKline } = window.EncryptosParts.backtestLegacyMarket(__legacyDeps);
    let { refreshVaultAndMasterUI, renderVaultModalList, pickBestMatchingStrategy, evaluateSingleSymbolInBatch } = window.EncryptosParts.backtestLegacyRunner1(__legacyDeps);
    let { runBatchBacktest } = window.EncryptosParts.backtestLegacyRunner2(__legacyDeps);
    let { renderBatchKpis, renderEquityCurveCanvas, getFilteredAndSortedResults, formatRangeBadge } = window.EncryptosParts.backtestLegacyResults1(__legacyDeps);
    let { renderResultsViews } = window.EncryptosParts.backtestLegacyResults2(__legacyDeps);
    let { openTradeAuditModal, renderModalTradesList, runDnaRefinementForActiveModalCoin, sendOrderToPaperBotBridge, downloadCsvFile, exportUnifiedRankingCsv, exportAllBatchTradesCsv } = window.EncryptosParts.backtestLegacyAudit(__legacyDeps);
    let { handleCloudButtonClick, hydrateFromCloud15sOrIndexedDb, handleOneTapPaste, handleFileSelect } = window.EncryptosParts.backtestLegacyCloud(__legacyDeps);
    let { bindEvents, boot } = window.EncryptosParts.backtestLegacyEvents(__legacyDeps);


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
          VERSION: '3.7-preview',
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
            const closes = c.map((x) => x.close);
            const e9 = calcEma(closes, 9), e21 = calcEma(closes, 21);
            const oosIdx = Math.floor(c.length * 0.70);
            const signals = [], equityCurve = [];
            let wins = 0, losses = 0, scratches = 0, net = 0, oosNet = 0, eq = 0, peak = 0, maxDd = 0, maxWave = 0, lastExit = 18;
            for (let i = 20; i < c.length - 2; i++) {
              if (i < lastExit + 2) continue;
              const cur = c[i];
              const w10 = c.slice(i - 10, i);
              const w32 = c.slice(Math.max(0, i - 32), i);
              const boxHigh = Math.max(...w10.map((x) => x.high));
              const boxLow = Math.min(...w10.map((x) => x.low));
              const span32 = Math.max(1e-9, Math.max(...w32.map((x) => x.high)) - Math.min(...w32.map((x) => x.low)));
              const coiled = (boxHigh - boxLow) / span32 <= 0.48;
              const avgVol = w10.reduce((s, x) => s + x.volume, 0) / w10.length;
              if (!(coiled && cur.close > boxHigh && cur.close > cur.open && e9[i] >= e21[i] * 0.999 && cur.volume >= avgVol * 1.15)) continue;
              const entry = cur.close;
              const risk = Math.max(entry * 0.004, Math.min(entry * 0.022, entry - Math.min(cur.low, (boxHigh + boxLow) / 2)));
              const stop = entry - risk, liq1 = entry + risk * 1.55, liq2 = entry + risk * 3.25, target = entry + risk * 6.0;
              let outcome = 'LOSS', resPct = -((risk / entry) * 100) - 0.15, exitIdx = i + 1, hitBe = false;
              for (let k = i + 1; k < Math.min(c.length, i + 75); k++) {
                if (c[k].low <= (hitBe ? entry * 1.0018 : stop)) {
                  exitIdx = k;
                  if (hitBe) { outcome = 'BE'; resPct = ((liq1 - entry) / entry) * 25 + 0.05 - 0.15; }
                  break;
                }
                if (!hitBe && c[k].high >= liq1) hitBe = true;
                if (c[k].high >= liq2) { outcome = 'WIN'; resPct = ((liq2 - entry) / entry) * 100 - 0.15; exitIdx = k; break; }
              }
              lastExit = exitIdx;
              resPct = Number(resPct.toFixed(2));
              if (outcome === 'WIN') { wins++; if (resPct > maxWave) maxWave = resPct; }
              else if (outcome === 'BE') scratches++;
              else losses++;
              net = Number((net + resPct).toFixed(2));
              if (i >= oosIdx) oosNet = Number((oosNet + resPct).toFixed(2));
              eq = Number((eq + resPct).toFixed(2));
              if (eq > peak) peak = eq;
              if (peak - eq > maxDd) maxDd = peak - eq;
              equityCurve.push({ time: c[exitIdx].time, equityPct: eq });
              signals.push({ time: cur.time, exitTime: c[exitIdx].time, inOutSample: i >= oosIdx ? 'OOS' : 'IS', side: 'LONG', setupTag: 'BOX➔🚀', entry, stop, liq1, liq2, target, outcome, resultPct: resPct });
            }
            const tot = wins + losses;
            const winRate = tot ? Math.round((wins / tot) * 100) : 0;
            const last = c[c.length - 1];
            const last10 = c.slice(-11, -1);
            const lHigh = Math.max(...last10.map((x) => x.high)), lLow = Math.min(...last10.map((x) => x.low));
            const inBox = last.close <= lHigh && last.close >= lLow && ((lHigh - lLow) / lLow) < 0.022;
            const best = {
              id: 'PREVIEW_SNIPER_V35',
              strategy: { name: '🎯 Mestre v3.5 (Sweep Limpeza + Saída Decisão)', stopLabel: 'Runner Livre', ruleId: 'IGN_SNIPER_COMPLETE_V35', riskPid: 'SURF_MEGA_RUNNER' },
              signals, equityCurve,
              stats: { wins, losses, scratches, totalExec: tot + scratches, winRate, oosNetPct: oosNet, netReturnPct: net, maxWavePct: maxWave, maxDrawdownPct: Number(maxDd.toFixed(2)), profitFactor: losses ? Number((Math.max(0.2, wins * 2.3) / losses).toFixed(2)) : 3.4, rankScore: Number((net * 1.4 + winRate * 0.5).toFixed(1)) }
            };
            const plan = { side: 'LONG', entry: last.close, stop: lLow * 0.998, liq1: last.close * 1.018, liq1Label: '1.55R BE', liq2: last.close * 1.038, liq2Label: 'Pool Liq', target: last.close * 1.075, maxLabel: 'Super Surf' };
            return {
              ok: true, symbol: normSym(ctx.symbol), tf: ctx.tf, features: c, strategies: [best], best,
              liveStatus: {
                strategyName: best.strategy.name,
                scoreLong: e9[e9.length - 1] >= e21[e21.length - 1] ? 76 : 58,
                directTrigger: !inBox && last.close > lHigh,
                decisionZone: { phase: inBox ? 'IN_DECISION_BOX' : 'TESTING_BORDER', label: inBox ? '📦 EM REGIÃO DE DECISÃO' : '🎯 Monitorando Borda', inBox, boxHigh: lHigh, boxLow: lLow, coilBars: 5, maxRangeLvl: 4, widthPct: Number((((lHigh - lLow) / lLow) * 100).toFixed(2)) },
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
            const payload = { symbol: normSym(symbol), tf, side: plan.side || 'LONG', entry: plan.entry, stop: plan.stop, liq1: plan.liq1, liq2: plan.liq2, target: plan.target, qty, ts: Date.now() };
            try { localStorage.setItem('eq5_pending_4d_order', JSON.stringify(payload)); } catch (_) {}
            return { payload, qtyFmt: String(qty), text: `🚀 ORDEM ${payload.symbol} (${payload.side}) | Lote Q: ${qty} | Ent: $${fmtPrice(plan.entry)} | Stop: $${fmtPrice(plan.stop)} | Liq1: $${fmtPrice(plan.liq1)} | Surf: $${fmtPrice(plan.target)}` };
          }
        };
      })();
    }

    /* =====================================================================
     * 2. ESTADO CENTRAL DO SCANNER + LABORATÓRIO DE BACKTEST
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
      // Memória do Scanner (sincronizada com Nuvem 15s + IndexedDB)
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

      // Configuração e Execução do Lote
      tf: '15m',
      limit: 500,
      mode: 'IGNITION_LONG',
      ruleLock: 'AUTO',
      surfLock: 'AUTO',
      capitalUsd: 10000,
      concurrency: 3,
      running: false,
      abortFlag: false,

      // Resultados Unificados + Memória de Features p/ Refinador DNA Instantâneo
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
     * 3. UTILITÁRIOS VISUAIS, REDE E CLIPBOARD (SAFARI iOS SAFE)
     * ===================================================================== */
    

    

    

    

    

    

    

    /* =====================================================================
     * 4. MOTOR DO SCANNER CALIBRADO P/ CLOUD 15S (COMPACTED & FULL)
     * ===================================================================== */
    

    

    

    /**
     * Pontua qualquer moeda vinda tanto do modo "compacted" (Nuvem 15s) quanto do modo "full/raw"
     */
    

    

    /**
     * Ingestão Universal (Suporta ticks silenciosos da Nuvem 15s sem interromper o usuário!)
     */
    

    

    

    

    

    

    

    /* =====================================================================
     * 5. COFRE GLOBAL DE ESTRATÉGIAS & EXECUÇÃO EM LOTE TURBO PARALELO (3X)
     * ===================================================================== */
    

    

    

    

    

    /* =====================================================================
     * 6. KPIs CONSOLIDADOS E CURVA DE PATRIMÔNIO INTERATIVA (TOUCH / HOVER)
     * ===================================================================== */
    

    

    /* =====================================================================
     * 7. FILTRAGEM, ORDENAÇÃO E TABELA UNIFICADA (SCANNER + BACKTEST + DNA)
     * ===================================================================== */
    

    

    

    /* =====================================================================
     * 8. AUDITORIA DE TRADES + REFINADOR DE DNA + PONTE PAPER BOT
     * ===================================================================== */
    

    

    

    

    /* =====================================================================
     * 9. EXPORTAÇÃO CSV + NUVEM CLICK HANDLER + BOOT AUTOMÁTICO CLOUD 15S
     * ===================================================================== */
    

    

    

    

    

    

    

    

    

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  })();
  
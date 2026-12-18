(function () {
    'use strict';
    const __globalDeps = {
      get PENDING_ORDER_KEY() { return PENDING_ORDER_KEY; }, set PENDING_ORDER_KEY(value) { PENDING_ORDER_KEY = value; },
      get autoLoopCtrl() { return autoLoopCtrl; }, set autoLoopCtrl(value) { autoLoopCtrl = value; },
      get checkRiskGuards() { return checkRiskGuards; }, set checkRiskGuards(value) { checkRiskGuards = value; },
      get closePaperPosition() { return closePaperPosition; }, set closePaperPosition(value) { closePaperPosition = value; },
      get connectLiveWebSocket() { return connectLiveWebSocket; }, set connectLiveWebSocket(value) { connectLiveWebSocket = value; },
      get copyTextSafe() { return copyTextSafe; }, set copyTextSafe(value) { copyTextSafe = value; },
      get fillCalculator() { return fillCalculator; }, set fillCalculator(value) { fillCalculator = value; },
      get fmtPrice() { return fmtPrice; }, set fmtPrice(value) { fmtPrice = value; },
      get fmtUsd() { return fmtUsd; }, set fmtUsd(value) { fmtUsd = value; },
      get listSnapshotsFromDb() { return listSnapshotsFromDb; }, set listSnapshotsFromDb(value) { listSnapshotsFromDb = value; },
      get normSym() { return normSym; }, set normSym(value) { normSym = value; },
      get openFallbackCloudSyncModal() { return openFallbackCloudSyncModal; }, set openFallbackCloudSyncModal(value) { openFallbackCloudSyncModal = value; },
      get openSnapshotDB() { return openSnapshotDB; }, set openSnapshotDB(value) { openSnapshotDB = value; },
      get parseAndIngestRawText() { return parseAndIngestRawText; }, set parseAndIngestRawText(value) { parseAndIngestRawText = value; },
      get pasteDebounceTimer() { return pasteDebounceTimer; }, set pasteDebounceTimer(value) { pasteDebounceTimer = value; },
      get renderCacheModalList() { return renderCacheModalList; }, set renderCacheModalList(value) { renderCacheModalList = value; },
      get renderReportView() { return renderReportView; }, set renderReportView(value) { renderReportView = value; },
      get renderRiskAndPaperBot() { return renderRiskAndPaperBot; }, set renderRiskAndPaperBot(value) { renderRiskAndPaperBot = value; },
      get renderScannerView() { return renderScannerView; }, set renderScannerView(value) { renderScannerView = value; },
      get renderTop10AndHfView() { return renderTop10AndHfView; }, set renderTop10AndHfView(value) { renderTop10AndHfView = value; },
      get saveRiskState() { return saveRiskState; }, set saveRiskState(value) { saveRiskState = value; },
      get setProgress() { return setProgress; }, set setProgress(value) { setProgress = value; },
      get showToast() { return showToast; }, set showToast(value) { showToast = value; },
      get state() { return state; }, set state(value) { state = value; },
      get syncGlobalMasterStrategyBanner() { return syncGlobalMasterStrategyBanner; }, set syncGlobalMasterStrategyBanner(value) { syncGlobalMasterStrategyBanner = value; },
      get updateHeaderAndBtcRegime() { return updateHeaderAndBtcRegime; }, set updateHeaderAndBtcRegime(value) { updateHeaderAndBtcRegime = value; }
    };

    // Os getters mantêm uma única instância do estado e dos contratos entre módulos.
    const __terminalDeps = {
      get CLOUD_CFG_KEY() { return CLOUD_CFG_KEY; }, set CLOUD_CFG_KEY(value) { CLOUD_CFG_KEY = value; },
      get DB_NAME() { return DB_NAME; }, set DB_NAME(value) { DB_NAME = value; },
      get DB_VERSION() { return DB_VERSION; }, set DB_VERSION(value) { DB_VERSION = value; },
      get DEFAULT_CLOUD_URL() { return DEFAULT_CLOUD_URL; }, set DEFAULT_CLOUD_URL(value) { DEFAULT_CLOUD_URL = value; },
      get PAGE_SIZE() { return PAGE_SIZE; }, set PAGE_SIZE(value) { PAGE_SIZE = value; },
      get PENDING_ORDER_KEY() { return PENDING_ORDER_KEY; }, set PENDING_ORDER_KEY(value) { PENDING_ORDER_KEY = value; },
      get RISK_STORE_KEY() { return RISK_STORE_KEY; }, set RISK_STORE_KEY(value) { RISK_STORE_KEY = value; },
      get SKIP_META_KEYS() { return SKIP_META_KEYS; }, set SKIP_META_KEYS(value) { SKIP_META_KEYS = value; },
      get autoLoopCtrl() { return autoLoopCtrl; }, set autoLoopCtrl(value) { autoLoopCtrl = value; },
      get checkRiskGuards() { return checkRiskGuards; }, set checkRiskGuards(value) { checkRiskGuards = value; },
      get cleanSeries() { return cleanSeries; }, set cleanSeries(value) { cleanSeries = value; },
      get closePaperPosition() { return closePaperPosition; }, set closePaperPosition(value) { closePaperPosition = value; },
      get connectLiveWebSocket() { return connectLiveWebSocket; }, set connectLiveWebSocket(value) { connectLiveWebSocket = value; },
      get fallbackCloudTimer() { return fallbackCloudTimer; }, set fallbackCloudTimer(value) { fallbackCloudTimer = value; },
      get fmtPrice() { return fmtPrice; }, set fmtPrice(value) { fmtPrice = value; },
      get fmtSigned() { return fmtSigned; }, set fmtSigned(value) { fmtSigned = value; },
      get fmtUsd() { return fmtUsd; }, set fmtUsd(value) { fmtUsd = value; },
      get getFilteredScannerAssets() { return getFilteredScannerAssets; }, set getFilteredScannerAssets(value) { getFilteredScannerAssets = value; },
      get initAutoLoopBridge() { return initAutoLoopBridge; }, set initAutoLoopBridge(value) { initAutoLoopBridge = value; },
      get lastFallbackCloudTs() { return lastFallbackCloudTs; }, set lastFallbackCloudTs(value) { lastFallbackCloudTs = value; },
      get lastVal() { return lastVal; }, set lastVal(value) { lastVal = value; },
      get listSnapshotsFromDb() { return listSnapshotsFromDb; }, set listSnapshotsFromDb(value) { listSnapshotsFromDb = value; },
      get loadRiskState() { return loadRiskState; }, set loadRiskState(value) { loadRiskState = value; },
      get lsrTrendToneText() { return lsrTrendToneText; }, set lsrTrendToneText(value) { lsrTrendToneText = value; },
      get normSym() { return normSym; }, set normSym(value) { normSym = value; },
      get openSnapshotDB() { return openSnapshotDB; }, set openSnapshotDB(value) { openSnapshotDB = value; },
      get parseAndIngestRawText() { return parseAndIngestRawText; }, set parseAndIngestRawText(value) { parseAndIngestRawText = value; },
      get pillarToneText() { return pillarToneText; }, set pillarToneText(value) { pillarToneText = value; },
      get pullFallbackCloudBatch() { return pullFallbackCloudBatch; }, set pullFallbackCloudBatch(value) { pullFallbackCloudBatch = value; },
      get renderAutoLoopStatusUI() { return renderAutoLoopStatusUI; }, set renderAutoLoopStatusUI(value) { renderAutoLoopStatusUI = value; },
      get renderCacheModalList() { return renderCacheModalList; }, set renderCacheModalList(value) { renderCacheModalList = value; },
      get renderReportView() { return renderReportView; }, set renderReportView(value) { renderReportView = value; },
      get renderRiskAndPaperBot() { return renderRiskAndPaperBot; }, set renderRiskAndPaperBot(value) { renderRiskAndPaperBot = value; },
      get renderScannerView() { return renderScannerView; }, set renderScannerView(value) { renderScannerView = value; },
      get renderTop10AndHfView() { return renderTop10AndHfView; }, set renderTop10AndHfView(value) { renderTop10AndHfView = value; },
      get rsiToneText() { return rsiToneText; }, set rsiToneText(value) { rsiToneText = value; },
      get salvageBrokenJson() { return salvageBrokenJson; }, set salvageBrokenJson(value) { salvageBrokenJson = value; },
      get saveRiskState() { return saveRiskState; }, set saveRiskState(value) { saveRiskState = value; },
      get saveSnapshotToDb() { return saveSnapshotToDb; }, set saveSnapshotToDb(value) { saveSnapshotToDb = value; },
      get scoreAssetFourPillars() { return scoreAssetFourPillars; }, set scoreAssetFourPillars(value) { scoreAssetFourPillars = value; },
      get scoreToneBadge() { return scoreToneBadge; }, set scoreToneBadge(value) { scoreToneBadge = value; },
      get scoreToneText() { return scoreToneText; }, set scoreToneText(value) { scoreToneText = value; },
      get setProgress() { return setProgress; }, set setProgress(value) { setProgress = value; },
      get showToast() { return showToast; }, set showToast(value) { showToast = value; },
      get signedToneText() { return signedToneText; }, set signedToneText(value) { signedToneText = value; },
      get state() { return state; }, set state(value) { state = value; },
      get syncGlobalMasterStrategyBanner() { return syncGlobalMasterStrategyBanner; }, set syncGlobalMasterStrategyBanner(value) { syncGlobalMasterStrategyBanner = value; },
      get syncLiveFundingRates() { return syncLiveFundingRates; }, set syncLiveFundingRates(value) { syncLiveFundingRates = value; },
      get tickPaperBotPrice() { return tickPaperBotPrice; }, set tickPaperBotPrice(value) { tickPaperBotPrice = value; },
      get tpsRatioToneText() { return tpsRatioToneText; }, set tpsRatioToneText(value) { tpsRatioToneText = value; },
      get updateHeaderAndBtcRegime() { return updateHeaderAndBtcRegime; }, set updateHeaderAndBtcRegime(value) { updateHeaderAndBtcRegime = value; }
    };
    let { scoreToneText, scoreToneBadge, pillarToneText, signedToneText, lsrTrendToneText, tpsRatioToneText, rsiToneText, showToast, fmtPrice, fmtUsd, fmtSigned, normSym, copyTextSafe, setProgress } = window.EncryptosParts.terminalFormat(__terminalDeps);
    let { saveRiskState, loadRiskState, openSnapshotDB, saveSnapshotToDb, listSnapshotsFromDb, renderCacheModalList } = window.EncryptosParts.terminalStorage(__terminalDeps);
    let { cleanSeries, lastVal, salvageBrokenJson, parseAndIngestRawText } = window.EncryptosParts.terminalParser(__terminalDeps);
    let { scoreAssetFourPillars } = window.EncryptosParts.terminalWyckoff(__terminalDeps);
    let { updateHeaderAndBtcRegime, renderTop10AndHfView, getFilteredScannerAssets, renderScannerView, renderReportView } = window.EncryptosParts.terminalScanner(__terminalDeps);
    let { checkRiskGuards, fillCalculator, closePaperPosition, renderRiskAndPaperBot, syncGlobalMasterStrategyBanner } = window.EncryptosParts.terminalRisk(__terminalDeps);
    let { syncLiveFundingRates, tickPaperBotPrice, connectLiveWebSocket } = window.EncryptosParts.terminalLive(__terminalDeps);
    let { renderAutoLoopStatusUI, initAutoLoopBridge } = window.EncryptosParts.terminalLoop(__terminalDeps);
    let { pullFallbackCloudBatch, openFallbackCloudSyncModal } = window.EncryptosParts.terminalCloud(__terminalDeps);
    let { boot } = window.EncryptosParts.terminalBoot(__terminalDeps);


    const DB_NAME = 'EncryptosQuantTerminalDB_v5';
    const DB_VERSION = 1;
    const PAGE_SIZE = 40;
    const PENDING_ORDER_KEY = 'eq5_pending_4d_order';
    const RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
    const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
    const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
    const SKIP_META_KEYS = new Set([
      'mode', 'manifest', 'timestamp', 'version', 'exchange', 'limit', 'scope', 'setup',
      'generated_at', 'generatedat', 'count', 'total', 'columns', 'schema', 'meta', 'metadata', 'status', 'ok', 'source'
    ]);

    const state = {
      activeTab: 'top10',
      topViewMode: 'sync',
      scannerFilter: 'all',
      scannerSort: 'bestSetup',
      scannerSearch: '',
      scannerPage: 1,
      snapshotId: null,
      snapshotSource: 'Demo Ignição Pura',
      prevSymbolMap: {},
      allAssets: [],
      validAssets: [],
      assetMap: {},
      rawSymbolsMap: {},
      btcContext: null,
      selectedSymbol: 'SOLUSDT',
      liveFundingMap: {},
      livePrices: {},
      ws: null,
      wsStreamKey: '',
      wsStats: { symTradesWindow: [], symCvdUsd: 0, btcPrice: null, connected: false },
      pendingExternalOrder: null,
      lastSeenOrderTs: 0,
      risk: {
        startingEquity: 10000,
        currentEquity: 10000,
        tradesToday: 0,
        consecutiveLosses: 0,
        maxDailyDrawdown: 0.015,
        maxTradesPerDay: 3,
        maxConsecutiveLosses: 2
      },
      openPositions: [],
      journal: []
    };

    // Read-only bridge used by the Paper ledger's one-time migration and
    // recovery path. The state remains owned by this app; the ledger is the
    // only cross-executor financial authority after bootstrap.
    window.__EQ_TERMINAL_STATE__ = state;

    let autoLoopCtrl = null;
    let pasteDebounceTimer = null;
    let fallbackCloudTimer = null;
    let lastFallbackCloudTs = 0;

    /* =====================================================================
     * 1. UTILITÁRIOS DE FORMATAÇÃO, ESCALA SEMÂNTICA 5 NÍVEIS, TOAST E CLIPBOARD
     * ===================================================================== */
    

    

    

    

    

    

    

    

    

    

    

    

    

    

    window.EncryptosParts.storageHandlers.closeModal(__globalDeps);

    /* =====================================================================
     * 2. PERSISTÊNCIA LOCAL (PAPER BOT) E INDEXEDDB (ÚLTIMOS 5 SNAPSHOTS + Δ)
     * ===================================================================== */
    

    

    

    

    

    window.EncryptosParts.storageHandlers.clearAllIndexedDbSnapshots(__globalDeps);

    window.EncryptosParts.storageHandlers.restoreCachedSnapshot(__globalDeps);

    

    /* =====================================================================
     * 3. PARSER UNIVERSAL EASSETS + MOTOR DOS 4 PILARES DE IGNIÇÃO PURA
     * ===================================================================== */
    

    

    

    

    

    /* =====================================================================
     * 4. RENDERIZAÇÃO DAS 4 ABAS (TOP 10, SCANNER, 12 PONTOS, RISCO/PAPERBOT)
     * ===================================================================== */
    

    

    

    

    

    /* =====================================================================
     * 5. GUARDIÃO DE RISCO DETERMINÍSTICO, PONTE EXTERNA & PAPER BOT LIVE
     * ===================================================================== */
    

    window.EncryptosParts.tradePanel.recalcPosition(__globalDeps);

    

    window.EncryptosParts.tradePanel.loadCurrentAssetIntoCalculator(__globalDeps);

    window.EncryptosParts.tradePanel.sendAssetToRisk(__globalDeps);

    window.EncryptosParts.tradePanel.copyOrderFromReport(__globalDeps);

    window.EncryptosParts.tradePanel.copyCalculatedOrder(__globalDeps);

    window.EncryptosParts.tradePanel.executePaperTrade(__globalDeps);

    

    window.EncryptosParts.tradePanel.closePaperPositionManual(__globalDeps);

    window.EncryptosParts.tradePanel.resetDailyRiskCounters(__globalDeps);

    window.EncryptosParts.tradePanel.exportJournalCsv(__globalDeps);

    window.EncryptosParts.tradePanel.clearJournalHistory(__globalDeps);

    

    window.EncryptosParts.tradePanel.checkPendingExternalOrder(__globalDeps);

    window.EncryptosParts.tradePanel.acceptPendingOrder(__globalDeps);

    window.EncryptosParts.tradePanel.dismissPendingOrder(__globalDeps);

    

    window.EncryptosParts.tradePanel.clearActiveGlobalStrategy(__globalDeps);

    /* =====================================================================
     * 6. WEBSOCKET LIVE BINANCE + FUNDING RATE + MONITOR DO PAPER BOT
     * ===================================================================== */
    

    

    

    /* =====================================================================
     * 7. CONEXÃO COM RADAR AUTOMÁTICO EM LOOP (js/strategy/auto-scanner-loop.js)
     * ===================================================================== */
    

    window.EncryptosParts.terminalEvents.toggleAutoScannerLoop(__globalDeps);
    window.EncryptosParts.terminalEvents.runAutoScannerLoopNow(__globalDeps);
    window.EncryptosParts.terminalEvents.handleAutoLoopIntervalChange(__globalDeps);
    window.EncryptosParts.terminalEvents.handleAutoLoopTfChange(__globalDeps);

    

    /* =====================================================================
     * 8. EVENTOS GLOBAIS, COLAGEM 1-TOQUE, UPLOAD E PONTE USERSCRIPTS
     * ===================================================================== */
    window.EncryptosParts.terminalEvents.switchMainTab(__globalDeps);

    window.EncryptosParts.terminalEvents.appSelectSymbol(__globalDeps);

    window.EncryptosParts.terminalEvents.setTopViewMode(__globalDeps);

    window.EncryptosParts.terminalEvents.applyQuickFilter(__globalDeps);

    window.EncryptosParts.terminalEvents.handleScannerSearch(__globalDeps);
    window.EncryptosParts.terminalEvents.handleScannerSort(__globalDeps);
    window.EncryptosParts.terminalEvents.changeScannerPage(__globalDeps);

    window.EncryptosParts.terminalEvents.handleOneTapClipboard(__globalDeps);

    window.EncryptosParts.terminalEvents.handleInstantPasteInput(__globalDeps);

    window.EncryptosParts.terminalEvents.processManualTextareaPaste(__globalDeps);

    window.EncryptosParts.terminalEvents.handleFileUpload(__globalDeps);

    window.EncryptosParts.terminalEvents.loadDemoSnapshot(__globalDeps);

    // Ganchos oficiais para Cloud Sync e Userscripts
    window.EncryptosParts.terminalEvents.onEAssetsSync(__globalDeps);
    window.EncryptosParts.terminalEvents.__receiveEassetsPayload(__globalDeps);
    window.addEventListener('eassets-bridge-payload', (ev) => {
      if (ev?.detail?.payload) parseAndIngestRawText(ev.detail.payload, ev.detail.source || 'Bridge eAssets', false);
    });
    window.addEventListener('message', (ev) => {
      if (ev?.data?.type === 'EASSETS_SYNC_PAYLOAD' && ev.data.rawJson) {
        parseAndIngestRawText(ev.data.rawJson, 'PostMessage Bridge', false);
      }
    });

    /* =====================================================================
     * 9. CONECTOR NUVEM FIREBASE INTEGRADO (CONTINGÊNCIA PARA O BOTÃO ☁️ NUVEM)
     * ===================================================================== */
    

    

    window.EncryptosParts.terminalEvents.handleCloudSyncClick(__globalDeps);

    /* =====================================================================
     * 10. INICIALIZAÇÃO (BOOT)
     * ===================================================================== */
    

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  })();
  
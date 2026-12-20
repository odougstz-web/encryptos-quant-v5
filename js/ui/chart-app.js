(function () {
    'use strict';
    // Os módulos compartilham apenas as dependências desta tela.
    const __chartDeps = {
      get DOM() { return DOM; }, set DOM(value) { DOM = value; },
      get EASSETS_METRICS() { return EASSETS_METRICS; }, set EASSETS_METRICS(value) { EASSETS_METRICS = value; },
      get ML_DATASET_KEY() { return ML_DATASET_KEY; }, set ML_DATASET_KEY(value) { ML_DATASET_KEY = value; },
      get ML_MODEL_KEY() { return ML_MODEL_KEY; }, set ML_MODEL_KEY(value) { ML_MODEL_KEY = value; },
      get PERF() { return PERF; }, set PERF(value) { PERF = value; },
      get STATE() { return STATE; }, set STATE(value) { STATE = value; },
      get activateSidebarTab() { return activateSidebarTab; }, set activateSidebarTab(value) { activateSidebarTab = value; },
      get applyChartMarkers() { return applyChartMarkers; }, set applyChartMarkers(value) { applyChartMarkers = value; },
      get autoMineCurrentChartToMl() { return autoMineCurrentChartToMl; }, set autoMineCurrentChartToMl(value) { autoMineCurrentChartToMl = value; },
      get bindEvents() { return bindEvents; }, set bindEvents(value) { bindEvents = value; },
      get cacheDomRefs() { return cacheDomRefs; }, set cacheDomRefs(value) { cacheDomRefs = value; },
      get calcEma() { return calcEma; }, set calcEma(value) { calcEma = value; },
      get changeSymbol() { return changeSymbol; }, set changeSymbol(value) { changeSymbol = value; },
      get changeTimeframe() { return changeTimeframe; }, set changeTimeframe(value) { changeTimeframe = value; },
      get checkBtcRelativeStrength() { return checkBtcRelativeStrength; }, set checkBtcRelativeStrength(value) { checkBtcRelativeStrength = value; },
      get clearAiPriceLines() { return clearAiPriceLines; }, set clearAiPriceLines(value) { clearAiPriceLines = value; },
      get closeSidebarPanel() { return closeSidebarPanel; }, set closeSidebarPanel(value) { closeSidebarPanel = value; },
      get connectLiveLiquidityDepth() { return connectLiveLiquidityDepth; }, set connectLiveLiquidityDepth(value) { connectLiveLiquidityDepth = value; },
      get disconnectLiveLiquidityDepth() { return disconnectLiveLiquidityDepth; }, set disconnectLiveLiquidityDepth(value) { disconnectLiveLiquidityDepth = value; },
      get computeCandleIndicatorSeries() { return computeCandleIndicatorSeries; }, set computeCandleIndicatorSeries(value) { computeCandleIndicatorSeries = value; },
      get computeTimelineFlipMarkers() { return computeTimelineFlipMarkers; }, set computeTimelineFlipMarkers(value) { computeTimelineFlipMarkers = value; },
      get connectLiveKlineWs() { return connectLiveKlineWs; }, set connectLiveKlineWs(value) { connectLiveKlineWs = value; },
      get copyTextSafe() { return copyTextSafe; }, set copyTextSafe(value) { copyTextSafe = value; },
      get decodeUrlHashPayloads() { return decodeUrlHashPayloads; }, set decodeUrlHashPayloads(value) { decodeUrlHashPayloads = value; },
      get detectEqhEql() { return detectEqhEql; }, set detectEqhEql(value) { detectEqhEql = value; },
      get drawFlowCanvas() { return drawFlowCanvas; }, set drawFlowCanvas(value) { drawFlowCanvas = value; },
      get drawHeatmapOverlay() { return drawHeatmapOverlay; }, set drawHeatmapOverlay(value) { drawHeatmapOverlay = value; },
      get ensureBacktestEngine() { return ensureBacktestEngine; }, set ensureBacktestEngine(value) { ensureBacktestEngine = value; },
      get ensureChartLib() { return ensureChartLib; }, set ensureChartLib(value) { ensureChartLib = value; },
      get escapeHtml() { return escapeHtml; }, set escapeHtml(value) { escapeHtml = value; },
      get exportMlDataset() { return exportMlDataset; }, set exportMlDataset(value) { exportMlDataset = value; },
      get extractMlFeatureVecFromBar() { return extractMlFeatureVecFromBar; }, set extractMlFeatureVecFromBar(value) { extractMlFeatureVecFromBar = value; },
      get fetchJson() { return fetchJson; }, set fetchJson(value) { fetchJson = value; },
      get fetchMultiExchangeLiquidity() { return fetchMultiExchangeLiquidity; }, set fetchMultiExchangeLiquidity(value) { fetchMultiExchangeLiquidity = value; },
      get flushLiveKlineTick() { return flushLiveKlineTick; }, set flushLiveKlineTick(value) { flushLiveKlineTick = value; },
      get fmtPrice() { return fmtPrice; }, set fmtPrice(value) { fmtPrice = value; },
      get fmtSigned() { return fmtSigned; }, set fmtSigned(value) { fmtSigned = value; },
      get fmtUsd() { return fmtUsd; }, set fmtUsd(value) { fmtUsd = value; },
      get ingestEassetsJson() { return ingestEassetsJson; }, set ingestEassetsJson(value) { ingestEassetsJson = value; },
      get ingestTimelinePack() { return ingestTimelinePack; }, set ingestTimelinePack(value) { ingestTimelinePack = value; },
      get initChart() { return initChart; }, set initChart(value) { initChart = value; },
      get inspectCandleForMl() { return inspectCandleForMl; }, set inspectCandleForMl(value) { inspectCandleForMl = value; },
      get installInlineFallbackEngine() { return installInlineFallbackEngine; }, set installInlineFallbackEngine(value) { installInlineFallbackEngine = value; },
      get isEngineValid() { return isEngineValid; }, set isEngineValid(value) { isEngineValid = value; },
      get isFreshEngineLoaded() { return isFreshEngineLoaded; }, set isFreshEngineLoaded(value) { isFreshEngineLoaded = value; },
      get isTvLibValid() { return isTvLibValid; }, set isTvLibValid(value) { isTvLibValid = value; },
      get loadAllData() { return loadAllData; }, set loadAllData(value) { loadAllData = value; },
      get loadEngineScriptOnce() { return loadEngineScriptOnce; }, set loadEngineScriptOnce(value) { loadEngineScriptOnce = value; },
      get loadScriptTag() { return loadScriptTag; }, set loadScriptTag(value) { loadScriptTag = value; },
      get mapKline() { return mapKline; }, set mapKline(value) { mapKline = value; },
      get mergeCoinGlassWalls() { return mergeCoinGlassWalls; }, set mergeCoinGlassWalls(value) { mergeCoinGlassWalls = value; },
      get normSym() { return normSym; }, set normSym(value) { normSym = value; },
      get openFallbackCloudSyncModal() { return openFallbackCloudSyncModal; }, set openFallbackCloudSyncModal(value) { openFallbackCloudSyncModal = value; },
      get plotCustomPlanLines() { return plotCustomPlanLines; }, set plotCustomPlanLines(value) { plotCustomPlanLines = value; },
      get persistMobileChartPrefs() { return persistMobileChartPrefs; }, set persistMobileChartPrefs(value) { persistMobileChartPrefs = value; },
      get syncChartLayerButtons() { return syncChartLayerButtons; }, set syncChartLayerButtons(value) { syncChartLayerButtons = value; },
      get readCoinEasSeries() { return readCoinEasSeries; }, set readCoinEasSeries(value) { readCoinEasSeries = value; },
      get rebuildSortedWallsCache() { return rebuildSortedWallsCache; }, set rebuildSortedWallsCache(value) { rebuildSortedWallsCache = value; },
      get renderAiPriceLines() { return renderAiPriceLines; }, set renderAiPriceLines(value) { renderAiPriceLines = value; },
      get renderAiSidebar() { return renderAiSidebar; }, set renderAiSidebar(value) { renderAiSidebar = value; },
      get renderEassetsChartOverlay() { return renderEassetsChartOverlay; }, set renderEassetsChartOverlay(value) { renderEassetsChartOverlay = value; },
      get renderEassetsToggleButtons() { return renderEassetsToggleButtons; }, set renderEassetsToggleButtons(value) { renderEassetsToggleButtons = value; },
      get renderEmaOverlay() { return renderEmaOverlay; }, set renderEmaOverlay(value) { renderEmaOverlay = value; },
      get renderIndicatorSubPanes() { return renderIndicatorSubPanes; }, set renderIndicatorSubPanes(value) { renderIndicatorSubPanes = value; },
      get renderLiquidityOverlay() { return renderLiquidityOverlay; }, set renderLiquidityOverlay(value) { renderLiquidityOverlay = value; },
      get renderMlSidebar() { return renderMlSidebar; }, set renderMlSidebar(value) { renderMlSidebar = value; },
      get renderMlWorkspaceModal() { return renderMlWorkspaceModal; }, set renderMlWorkspaceModal(value) { renderMlWorkspaceModal = value; },
      get renderSignalsSidebar() { return renderSignalsSidebar; }, set renderSignalsSidebar(value) { renderSignalsSidebar = value; },
      get renderWallsSidebar() { return renderWallsSidebar; }, set renderWallsSidebar(value) { renderWallsSidebar = value; },
      get renderWatchlist() { return renderWatchlist; }, set renderWatchlist(value) { renderWatchlist = value; },
      get renderWyckoffOverlay() { return renderWyckoffOverlay; }, set renderWyckoffOverlay(value) { renderWyckoffOverlay = value; },
      get runAiAnalysis() { return runAiAnalysis; }, set runAiAnalysis(value) { runAiAnalysis = value; },
      get safeLsGet() { return safeLsGet; }, set safeLsGet(value) { safeLsGet = value; },
      get safeLsSet() { return safeLsSet; }, set safeLsSet(value) { safeLsSet = value; },
      get sanitizeSeriesData() { return sanitizeSeriesData; }, set sanitizeSeriesData(value) { sanitizeSeriesData = value; },
      get scheduleChartResize() { return scheduleChartResize; }, set scheduleChartResize(value) { scheduleChartResize = value; },
      get scheduleFlowDraw() { return scheduleFlowDraw; }, set scheduleFlowDraw(value) { scheduleFlowDraw = value; },
      get scheduleHeatmapDraw() { return scheduleHeatmapDraw; }, set scheduleHeatmapDraw(value) { scheduleHeatmapDraw = value; },
      get scoreSampleWithMlModel() { return scoreSampleWithMlModel; }, set scoreSampleWithMlModel(value) { scoreSampleWithMlModel = value; },
      get scoreToneText() { return scoreToneText; }, set scoreToneText(value) { scoreToneText = value; },
      get setLoading() { return setLoading; }, set setLoading(value) { setLoading = value; },
      get showToast() { return showToast; }, set showToast(value) { showToast = value; },
      get signedToneText() { return signedToneText; }, set signedToneText(value) { signedToneText = value; },
      get styleToggleBtn() { return styleToggleBtn; }, set styleToggleBtn(value) { styleToggleBtn = value; },
      get syncAiToggleButton() { return syncAiToggleButton; }, set syncAiToggleButton(value) { syncAiToggleButton = value; },
      get syncChartDimensionsNow() { return syncChartDimensionsNow; }, set syncChartDimensionsNow(value) { syncChartDimensionsNow = value; },
      get syncSidebarButtonStyle() { return syncSidebarButtonStyle; }, set syncSidebarButtonStyle(value) { syncSidebarButtonStyle = value; },
      get toggleSidebarPanel() { return toggleSidebarPanel; }, set toggleSidebarPanel(value) { toggleSidebarPanel = value; },
      get toggleZenMode() { return toggleZenMode; }, set toggleZenMode(value) { toggleZenMode = value; },
      get trainLogisticMlModel() { return trainLogisticMlModel; }, set trainLogisticMlModel(value) { trainLogisticMlModel = value; },
      get updateEngineStatusBadge() { return updateEngineStatusBadge; }, set updateEngineStatusBadge(value) { updateEngineStatusBadge = value; },
      get updateHeaderPrice() { return updateHeaderPrice; }, set updateHeaderPrice(value) { updateHeaderPrice = value; },
      get updateOhlcLegend() { return updateOhlcLegend; }, set updateOhlcLegend(value) { updateOhlcLegend = value; },
      get updateSubPanesReadoutAtTime() { return updateSubPanesReadoutAtTime; }, set updateSubPanesReadoutAtTime(value) { updateSubPanesReadoutAtTime = value; },
      get winRateToneText() { return winRateToneText; }, set winRateToneText(value) { winRateToneText = value; }
    };
    let { scoreToneText, scoreToneBadge, signedToneText, winRateToneText, normSym, fmtPrice, fmtUsd, fmtSigned, escapeHtml, safeLsGet, safeLsSet, sanitizeSeriesData, loadEassetsToggles, getInitialSymbol, cacheDomRefs, showToast, setLoading, copyTextSafe } = window.EncryptosParts.chartFormat(__chartDeps);
    let { fetchJson, isTvLibValid, loadScriptTag, ensureChartLib, isEngineValid, updateEngineStatusBadge, loadEngineScriptOnce } = window.EncryptosParts.chartDependencies(__chartDeps);
    let { installInlineFallbackEngine } = window.EncryptosParts.chartFallbackEngine(__chartDeps);
    let { isFreshEngineLoaded, ensureBacktestEngine, mapKline, calcEma, renderEmaOverlay, updateOhlcLegend, updateHeaderPrice } = window.EncryptosParts.chartIndicators(__chartDeps);
    let { syncChartDimensionsNow, scheduleChartResize, initChart } = window.EncryptosParts.chartSetup(__chartDeps);
    let { fetchMultiExchangeLiquidity, mergeCoinGlassWalls, rebuildSortedWallsCache, scheduleHeatmapDraw, connectLiveLiquidityDepth, disconnectLiveLiquidityDepth } = window.EncryptosParts.liquidityBook(__chartDeps);
    let { drawHeatmapOverlay, renderWallsSidebar, renderLiquidityOverlay } = window.EncryptosParts.liquidityView(__chartDeps);
    let { detectEqhEql, renderWyckoffOverlay } = window.EncryptosParts.wyckoffOverlay(__chartDeps);
    let { computeTimelineFlipMarkers, applyChartMarkers, clearAiPriceLines, plotCustomPlanLines } = window.EncryptosParts.chartMarkers(__chartDeps);
    let { renderAiPriceLines, updateSubPanesReadoutAtTime, scheduleFlowDraw, drawFlowCanvas } = window.EncryptosParts.flowView(__chartDeps);
    let { checkBtcRelativeStrength, ingestTimelinePack, ingestEassetsJson, syncAiToggleButton, renderEassetsToggleButtons, readCoinEasSeries, computeCandleIndicatorSeries } = window.EncryptosParts.chartData(__chartDeps);
    let { renderEassetsChartOverlay, renderIndicatorSubPanes } = window.EncryptosParts.indicatorView(__chartDeps);
    let { runAiAnalysis } = window.EncryptosParts.chartAnalysis1(__chartDeps);
    let { renderAiSidebar } = window.EncryptosParts.chartAnalysis2(__chartDeps);
    let { scoreSampleWithMlModel, extractMlFeatureVecFromBar, inspectCandleForMl, autoMineCurrentChartToMl, trainLogisticMlModel } = window.EncryptosParts.chartTraining(__chartDeps);
    let { renderMlSidebar, renderMlWorkspaceModal, exportMlDataset } = window.EncryptosParts.mlView(__chartDeps);
    let { renderSignalsSidebar, renderWatchlist, activateSidebarTab, closeSidebarPanel, toggleSidebarPanel, syncSidebarButtonStyle, toggleZenMode } = window.EncryptosParts.chartSidebar(__chartDeps);
    let { flushLiveKlineTick, connectLiveKlineWs, loadAllData, changeSymbol, changeTimeframe } = window.EncryptosParts.chartLive(__chartDeps);
    let { decodeUrlHashPayloads, styleToggleBtn, openFallbackCloudSyncModal } = window.EncryptosParts.chartEvents1(__chartDeps);
    let { bindEvents, boot } = window.EncryptosParts.chartEvents2(__chartDeps);


    const DEFAULT_WL = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'CKBUSDT', 'DOGEUSDT'];
    const ML_DATASET_KEY = 'eq_tv_ml_candle_dataset_v1';
    const ML_MODEL_KEY = 'eq_tv_ml_trained_model_v1';

    const EASSETS_METRICS = [
      { key: 'ema_trend', label: 'EMA Trend', lineCol: '#e4e4e7' },
      { key: 'rsi', label: 'RSI', lineCol: '#a1a1aa' },
      { key: 'trades_second', label: 'TPS', lineCol: '#00ff88' },
      { key: 'trades_minute', label: 'Trd/Min', lineCol: '#22c55e' },
      { key: 'trades_level', label: 'Trd Lvl', lineCol: '#f97316' },
      { key: 'exp', label: 'EXP USD', lineCol: '#22c55e' },
      { key: 'exp_btc', label: 'EXP BTC', lineCol: '#00ff88' },
      { key: 'range_level', label: 'Range R4/R5', lineCol: '#f97316' },
      { key: 'lsr', label: 'LSR', lineCol: '#ff1e42' },
      { key: 'oi', label: 'OI Trend', lineCol: '#00ff88' },
      { key: 'daily', label: '1D Var/Trd', lineCol: '#d4d4d8' }
    ];

    /* ---------------------------------------------------------------------
     * A. ESCALA SEMÂNTICA 5 NÍVEIS & UTILITÁRIOS SEGUROS
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    

    

    

    

    

    

    

    const IS_COMPACT_MOBILE = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;
    const MOBILE_CHART_PREFS_KEY = 'eq_tv_mobile_chart_prefs_v1';
    const MOBILE_CHART_PREFS = IS_COMPACT_MOBILE ? (safeLsGet(MOBILE_CHART_PREFS_KEY, {}) || {}) : {};
    const mobileVisualPref = (key, mobileDefault, desktopDefault) => IS_COMPACT_MOBILE
      ? (typeof MOBILE_CHART_PREFS[key] === 'boolean' ? MOBILE_CHART_PREFS[key] : mobileDefault)
      : desktopDefault;

    const STATE = {
      symbol: getInitialSymbol(),
      tf: '15m',
      candleLimit: 500,
      minWallUsd: 0,
      showAi: false,
      aiAnalyzed: false,
      aiMode: 'IGNITION_LONG',
      aiLeverage: 10,
      aiStopMode: 'MARGIN_100',
      aiStopFixedPct: 5,
      aiBeTriggerPct: 5,
      showFlip1m: mobileVisualPref('showFlip1m', false, true),
      showWyckoff: false,
      showLiquidity: mobileVisualPref('showLiquidity', false, true),
      showEma: mobileVisualPref('showEma', false, true),
      showFlow: mobileVisualPref('showFlow', false, true),
      flowCollapsed: false,
      zenMode: false,
      sidebarDesktopOpen: true,
      mobileSheetTall: false,
      showSubPanes: false,
      glueToCandles: mobileVisualPref('glueToCandles', false, true),
      autoSnap: true,
      showHud: false,
      activeSideTab: 'ai',

      chart: null,
      candleSeries: null,
      volumeSeries: null,
      ema9Series: null,
      ema21Series: null,
      liqLines: [],
      wyckoffLines: [],
      aiLines: [],
      heatmapRaf: 0,

      candles: [],
      btcCandles: [],
      walls: [],
      sortedWalls: [],
      maxSortedWallUsd: 1,
      cgPack: null,
      fundingRate: null,
      eassetsMap: {},
      timelineMap: {},
      flipMarkers: [],
      eassetsToggles: loadEassetsToggles(),
      subCharts: new Map(),
      computedSeries: {},
      isSyncingRange: false,
      markers: [],

      aiOptResult: null,
      aiSignals: [],
      aiStrategies: [],
      aiSelectedStratId: null,
      aiCurrent: null,
      aiStats: null,
      aiRefinementReport: null,

      wyckoffBox: { high: 0, low: 0 },
      eqhEql: { eqHigh: null, eqLow: null, eqHighTouches: 0, eqLowTouches: 0 },
      oiPoints: [],
      lsrPoints: [],
      btcHigherLow: false,
      watchlist: safeLsGet('eq_tv_watchlist', [...DEFAULT_WL]),
      ws: null,
      wsIsSpot: false,
      abortCtrl: null,
      loadSeq: 0,

      mlClickMode: false,
      mlSelectedTime: null,
      mlSelectedSnapshot: null,
      mlLoading: false,
      mlHorizonBars: 24,
      mlTargetR: 2.5,
      mlDataset: safeLsGet(ML_DATASET_KEY, []),
      mlModel: safeLsGet(ML_MODEL_KEY, null)
    };

    function persistMobileChartPrefs() {
      if (!IS_COMPACT_MOBILE) return;
      safeLsSet(MOBILE_CHART_PREFS_KEY, {
        showFlip1m: STATE.showFlip1m,
        showLiquidity: STATE.showLiquidity,
        showEma: STATE.showEma,
        showFlow: STATE.showFlow,
        glueToCandles: STATE.glueToCandles
      });
    }

    function syncChartLayerButtons() {
      styleToggleBtn('btn-ind-flip', STATE.showFlip1m);
      styleToggleBtn('btn-ind-liq', STATE.showLiquidity);
      styleToggleBtn('btn-ind-ema', STATE.showEma);
      styleToggleBtn('btn-ind-flow', STATE.showFlow);
      const glueBtn = document.getElementById('btn-toggle-glue');
      if (glueBtn) {
        glueBtn.textContent = STATE.glueToCandles ? 'Grudar Candles: ON' : 'Grudar Candles: OFF';
        glueBtn.className = STATE.glueToCandles
          ? 'px-2 py-0.5 rounded-md border bg-terminal-850 text-white border-terminal-700 font-semibold transition'
          : 'px-2 py-0.5 rounded-md border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
      }
    }

    const DOM = {};
    const PERF = {
      chartW: 0,
      chartH: 0,
      heatmapCtx: null,
      flowCtx: null,
      wsPendingBar: null,
      wsRaf: 0,
      resizeRaf: 0,
      rangeRaf: 0,
      flowRaf: 0,
      lastDomTickTs: 0,
      lastHoverTime: null,
      lastHdrPriceTxt: '',
      lastHdrChgTxt: '',
      lastLegSymTxt: ''
    };

    

    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * A2. AUTO-LOADER & FALLBACK BLINDADO DO BACKTEST ENGINE
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * B. GRÁFICO TRADINGVIEW 60FPS (PRETO CARBONO + SEMÂNTICA 5 NÍVEIS)
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * C. LIQUIDEZ MULTI-CORRETORAS + HEATMAP HD (ESCALA SEMÂNTICA 5 NÍVEIS)
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * D. EQH/EQL + WYCKOFF + IGNIÇÃO 1M + MARCADORES E LINHAS DA IA
     * --------------------------------------------------------------------- */
    

    

    

    

    STATE.paperEntryFeed = window.EncryptosChartPaperEntries?.mount({
      getContext: () => {
        const loaded = STATE.paperEntryMarket;
        return loaded && loaded.symbol === STATE.symbol && loaded.tf === STATE.tf
          ? { ...loaded, candles: STATE.candles } : null;
      },
      getSeries: () => STATE.candleSeries,
      repaint: applyChartMarkers,
      button: document.getElementById('btn-paper-entries')
    });
    window.__EQ_REFRESH_MERGED_MARKERS__ = applyChartMarkers;

    

    

    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * E2. SÉRIES EASSETS VELA A VELA, HUD, SUB-PAINÉIS & BOTÃO IA
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * F. MOTOR IA INTEGRADO (ESCALA SEMÂNTICA 5 NÍVEIS NO PAINEL LATERAL)
     * --------------------------------------------------------------------- */
    

    

    /* ---------------------------------------------------------------------
     * G. LABORATÓRIO ML MULTI-TF POR VELA
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    

    /* ---------------------------------------------------------------------
     * H. LISTAS LATERAIS, CARREGAMENTO COMPLETO, WEBSOCKET & EVENTOS
     * --------------------------------------------------------------------- */
    

    

    

    

    

    

    

    

    

    

    

    

    

    

    

    

    window.__cgView101 = () => {
      const scale = STATE.chart?.timeScale(), series = STATE.candleSeries;
      const tf = /^(\d+)([mhd])$/i.exec(STATE.tf);
      if (!scale || !series || !tf) return null;
      const seconds = Number(tf[1]) * ({ m:60, h:3600, d:86400 })[tf[2].toLowerCase()];
      const spacing = scale.options().barSpacing;
      return {
        symbol: STATE.symbol,
        width: scale.width(),
        height: document.getElementById('tv-chart-mount').clientHeight - scale.height(),
        span: Math.max(2, Math.min(24, spacing * 600 / seconds)),
        toY: price => series.priceToCoordinate(price),
        x: ms => {
          const bar = Math.floor(ms / 1000 / seconds) * seconds;
          const pos = scale.timeToCoordinate(bar);
          return Number.isFinite(pos) ? pos + spacing * ((ms / 1000 - bar) / seconds - .5) : null;
        }
      };
    };
    window.__EQ_CHART_BRIDGE__ = {
      toast: showToast,
      getState: () => ({
        symbol: STATE.symbol,
        tf: STATE.tf,
        candles: STATE.candles,
        btcCandles: STATE.btcCandles,
        oiPoints: STATE.oiPoints,
        lsrPoints: STATE.lsrPoints,
        fundingRate: STATE.fundingRate,
        walls: STATE.walls,
        eqhEql: STATE.eqhEql,
        eassetsCoin: STATE.eassetsMap[STATE.symbol] || window.EncryptosCloudSync?.getCoinSnapshot?.(STATE.symbol) || null,
        timelineRows: STATE.timelineMap[STATE.symbol] || window.EncryptosCloudSync?.getCoinTimeline?.(STATE.symbol) || [],
        aiCurrent: STATE.aiCurrent,
        aiStats: STATE.aiStats
      }),
      plotCustomPlan: (plan) => plotCustomPlanLines(plan, true, STATE.aiCurrent?.decisionZone),
      setTf: changeTimeframe,
      runAi: () => runAiAnalysis(false)
    };

    

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  })();
  
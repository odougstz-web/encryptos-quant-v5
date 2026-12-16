(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestRunner = function (__eqDeps) {

function refreshVaultAndMasterUI() {
      const engine = window.EncryptosBacktestEngine;
      if (!engine) return;
      const vault = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];
      const master = engine.getGlobalPanelStrategy ? engine.getGlobalPanelStrategy() : null;
      const optGrp = document.getElementById('optgrp-saved-vault');
      const cntPill = document.getElementById('vault-count-pill');
      if (cntPill) cntPill.textContent = `(${vault.length})`;
      if (optGrp) {
        optGrp.innerHTML = vault.length
          ? vault.map((sp) => `<option value="VAULT:${sp.id}">${sp.name}</option>`).join('')
          : '<option value="AUTO" disabled>(Nenhuma salva ainda)</option>';
      }
      const bar = document.getElementById('panel-master-bar');
      const nameEl = document.getElementById('panel-master-name');
      if (bar && nameEl) {
        if (master) { bar.classList.remove('hidden'); nameEl.textContent = master.name; }
        else bar.classList.add('hidden');
      }
    }

function renderVaultModalList() {
      const box = document.getElementById('vault-list-box');
      const engine = window.EncryptosBacktestEngine;
      if (!box || !engine) return;
      const vault = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];
      const master = engine.getGlobalPanelStrategy ? engine.getGlobalPanelStrategy() : null;
      if (!vault.length) {
        box.innerHTML = '<div class="text-center text-[#8a8a95] py-6 bg-terminal-950 rounded-xl border border-terminal-800">Nenhuma estratégia salva ainda.</div>';
        return;
      }
      box.innerHTML = vault.map((sp) => {
        const isMaster = master && master.id === sp.id;
        return `
          <div class="bg-terminal-950 border ${isMaster ? 'border-[#00ff88]/60' : 'border-terminal-800'} rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <strong class="text-white truncate block">${sp.name}</strong>
              <div class="text-[10px] text-[#8a8a95]">${sp.baseRuleId} · ${sp.riskPid}</div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-vault-pin="${sp.id}" class="px-2.5 py-1 rounded-lg ${isMaster ? 'badge-great' : 'bg-terminal-850 text-white border border-terminal-700'} font-bold text-[10px]">${isMaster ? '✓ Mestre' : '🌐 Fixar'}</button>
              <button type="button" data-vault-del="${sp.id}" class="px-2 py-1 rounded-lg badge-bad font-bold text-[10px]">🗑️</button>
            </div>
          </div>
        `;
      }).join('');
    }

function pickBestMatchingStrategy(optRes, features, ctx) {
      const engine = window.EncryptosBacktestEngine;
      if (!optRes || !Array.isArray(optRes.strategies) || !optRes.strategies.length) return optRes;
      if (String(__eqDeps.STATE.ruleLock).startsWith('VAULT:')) {
        const vid = __eqDeps.STATE.ruleLock.slice(6);
        const found = optRes.strategies.find((s) => s.id === vid || s.strategy?.dnaSpec?.id === vid);
        if (found) {
          const lv = engine?.evaluateLiveStatus ? engine.evaluateLiveStatus(found, features, ctx) : optRes.liveStatus;
          return { ...optRes, best: found, liveStatus: lv };
        }
      }
      if (__eqDeps.STATE.ruleLock === 'AUTO' && __eqDeps.STATE.surfLock === 'AUTO') return optRes;
      if (__eqDeps.STATE.ruleLock === 'PANEL_MASTER') return optRes;

      const matching = optRes.strategies.filter((s) => {
        const ruleOk = __eqDeps.STATE.ruleLock === 'AUTO' || s.strategy?.ruleId === __eqDeps.STATE.ruleLock;
        const surfOk = __eqDeps.STATE.surfLock === 'AUTO' || s.strategy?.riskPid === __eqDeps.STATE.surfLock;
        return ruleOk && surfOk;
      });
      if (!matching.length) return optRes;
      const chosen = matching[0];
      const liveStatus = engine?.evaluateLiveStatus ? engine.evaluateLiveStatus(chosen, features, ctx) : optRes.liveStatus;
      return { ...optRes, best: chosen, liveStatus };
    }

async function fetchKlinesWithFallback(sym, tf, limit) {
      const clean = (0, __eqDeps.normSym)(sym);
      const multMatch = clean.match(/^(1000000|1000)([A-Z0-9]+)(USDT|USDC)$/);
      const spotSymbol = multMatch ? (multMatch[2] + multMatch[3]) : clean;
      const scale = multMatch ? Number(multMatch[1]) : 1;
      const endpoints = [
        {
          url: `https://fapi.binance.com/fapi/v1/klines?symbol=${clean}&interval=${tf}&limit=${limit}`,
          source: 'Binance USD-M Futures',
          scale: 1
        },
        {
          url: `https://api.binance.com/api/v3/klines?symbol=${spotSymbol}&interval=${tf}&limit=${limit}`,
          source: 'Binance Spot (fallback)',
          scale: scale
        },
        {
          url: `https://data-api.binance.vision/api/v3/klines?symbol=${spotSymbol}&interval=${tf}&limit=${limit}`,
          source: 'Binance Vision (fallback)',
          scale: scale
        }
      ];
      const failures = [];
      for (const endpoint of endpoints) {
        const raw = await (0, __eqDeps.fetchJson)(endpoint.url);
        if (!Array.isArray(raw) || raw.length < 35) {
          failures.push(endpoint.source + ': sem histórico suficiente');
          continue;
        }
        let rows = raw;
        if (endpoint.scale !== 1) {
          rows = raw.map((row) => {
            if (!Array.isArray(row)) return row;
            const scaled = row.slice();
            for (let i = 1; i <= 4; i++) {
              const value = Number(scaled[i]);
              if (Number.isFinite(value)) scaled[i] = String(value * endpoint.scale);
            }
            return scaled;
          });
        }
        return { raw: rows, source: endpoint.source, reason: '' };
      }
      return { raw: null, source: '', reason: failures.join(' · ') || 'Nenhuma fonte respondeu.' };
    }

    async function evaluateSingleSymbolInBatch(sym, btcRaw, btcCandles, derivPeriod, savedDna, btcDataSource) {
      const engine = window.EncryptosBacktestEngine;
      const marketData = sym === 'BTCUSDT' && Array.isArray(btcRaw) && btcRaw.length >= 35
        ? { raw: btcRaw, source: btcDataSource || 'BTC referência' }
        : await fetchKlinesWithFallback(sym, __eqDeps.STATE.tf, __eqDeps.STATE.limit);
      const klRaw = marketData.raw;
      if (!Array.isArray(klRaw) || klRaw.length < 35) {
        throw new Error('Candles indisponíveis (' + (marketData.reason || 'menos de 35 velas') + ')');
      }

      const [oiRaw, lsrRaw] = await Promise.all([
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=250`),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=250`)
      ]);

      const candles = klRaw.map(__eqDeps.mapKline);
      const oiPoints = Array.isArray(oiRaw) ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value)) : [];
      const lsrPoints = Array.isArray(lsrRaw) ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value)) : [];

      const liveCloudSnap = window.EncryptosCloudSync?.getCoinSnapshot?.(sym) || null;
      const liveCloudTl = window.EncryptosCloudSync?.getCoinTimeline?.(sym) || null;

      const ctx = {
        symbol: sym,
        tf: __eqDeps.STATE.tf,
        mode: __eqDeps.STATE.mode,
        candles,
        btcCandles: sym === 'BTCUSDT' ? candles : btcCandles,
        oiPoints,
        lsrPoints,
        fundingRate: __eqDeps.STATE.liveFundingMap[sym] ?? null,
        eassetsSnapshot: __eqDeps.STATE.eassetsRawMap[sym] || liveCloudSnap || null,
        timelineRows: __eqDeps.STATE.timelineMap[sym] || (Array.isArray(liveCloudTl) && liveCloudTl.length ? liveCloudTl : null),
        savedDnaSpecs: savedDna,
        marketDataSource: marketData.source,
        config: {
          leverage: __eqDeps.STATE.leverage,
          stopMode: __eqDeps.STATE.stopMode,
          stopFixedPct: __eqDeps.STATE.stopFixedPct,
          beTriggerPct: __eqDeps.STATE.beTriggerPct
        },
        autoRefinePerCoin: __eqDeps.STATE.ruleLock === 'AUTO',
        forcePanelMaster: __eqDeps.STATE.ruleLock === 'PANEL_MASTER',
        respectPanelMaster: false
      };

      let opt = engine.runFullOptimization(ctx);
      opt = (0, __eqDeps.pickBestMatchingStrategy)(opt, opt?.features, ctx);
      if (!opt || !opt.ok || !opt.best) return null;

      __eqDeps.STATE.featuresBySym[sym] = opt.features;
      __eqDeps.STATE.ctxBySym[sym] = ctx;

      const lastFeat = Array.isArray(opt.features) && opt.features.length ? opt.features[opt.features.length - 1] : null;
      const scanSnap = __eqDeps.STATE.scannerBySym[sym] || {
        symbol: sym, price: candles[candles.length - 1].close,
        tps1m: Number((lastFeat?.tpsNow ?? 0).toFixed(1)), tpsRatio: Number((lastFeat?.tpsJumpRatio ?? 1).toFixed(2)),
        maxTrdLvl: lastFeat?.trdLvl ?? 0, effOiTrend: Number((lastFeat?.oiGreenBull ? 1.2 : -0.4).toFixed(2)),
        lsrCurr: lsrPoints.length ? Number(lsrPoints[lsrPoints.length - 1].value.toFixed(2)) : null,
        effLsrTrend: Number((lastFeat?.lsrGreenBull ? -1.2 : 0.4).toFixed(2)),
        exp5m: Number((lastFeat?.exp ?? 0).toFixed(1)), expBtc5m: Number((lastFeat?.expBtc ?? 0).toFixed(1)),
        rsi5m: Number((lastFeat?.rsi ?? 50).toFixed(0)), maxRange: Math.max(lastFeat?.rangeLvl ?? 0, lastFeat?.preMaxRangeLvl ?? 0),
        isSniperCandidate: Boolean(lastFeat?.boxSweepReclaimUp || lastFeat?.heldHigherLowVsBtc),
        pillars: opt.liveStatus?.pillars || { p1: lastFeat?.p1L || 0, p2: lastFeat?.p2L || 0, p3: lastFeat?.p3L || 0, p4: lastFeat?.p4L || 0 },
        ignitionLong: opt.liveStatus?.scoreLong || lastFeat?.ignitionScoreLong || 0
      };

      const oosIdx = Math.floor(candles.length * 0.70);
      return {
        symbol: sym, tf: __eqDeps.STATE.tf, lastPrice: candles[candles.length - 1].close,
        firstTime: candles[0].time, oosTime: candles[oosIdx]?.time || candles[0].time,
        heldHigherLowVsBtc: Boolean(lastFeat?.heldHigherLowVsBtc),
        boxSweepReclaimUp: Boolean(lastFeat?.boxSweepReclaimUp),
        fromCloudFeed: Boolean(opt.features?.dataFeedMeta?.mtf?.fromCloud || liveCloudSnap),
        marketDataSource: marketData.source,
        best: opt.best, liveStatus: opt.liveStatus, scanner: scanSnap
      };
    }

async function runBatchBacktest() {
      if (__eqDeps.STATE.running) return;
      const engine = window.EncryptosBacktestEngine;
      if (!engine) { (0, __eqDeps.showToast)('Motor indisponível.', 'err'); return; }

      const rawInput = document.getElementById('symbols-input')?.value || '';
      const symbols = Array.from(new Set(rawInput.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean).map(__eqDeps.normSym))).slice(0, 60);
      if (!symbols.length) { (0, __eqDeps.showToast)('Informe ao menos 1 moeda.', 'err'); return; }

      (0, __eqDeps.syncRiskSummaryBar)();
      __eqDeps.STATE.tf = document.getElementById('sel-tf')?.value || '15m';
      __eqDeps.STATE.limit = Number(document.getElementById('sel-limit')?.value) || 500;
      __eqDeps.STATE.mode = document.getElementById('sel-mode')?.value || 'IGNITION_LONG';
      __eqDeps.STATE.ruleLock = document.getElementById('sel-rule-lock')?.value || 'AUTO';
      __eqDeps.STATE.surfLock = document.getElementById('sel-surf-lock')?.value || 'AUTO';
      __eqDeps.STATE.capitalUsd = Math.max(50, Number(document.getElementById('inp-capital')?.value) || 10000);
      __eqDeps.STATE.concurrency = Math.max(1, Math.min(4, Number(document.getElementById('sel-concurrency')?.value) || 3));

      __eqDeps.STATE.running = true;
      __eqDeps.STATE.abortFlag = false;
      __eqDeps.STATE.results = [];
      __eqDeps.STATE.failedSymbols = [];
      __eqDeps.STATE.featuresBySym = {};
      __eqDeps.STATE.ctxBySym = {};
      __eqDeps.STATE.selectedCurveSym = null;
      __eqDeps.STATE.page = 1;
      (0, __eqDeps.renderBatchKpis)();
      (0, __eqDeps.renderEquityCurveCanvas)();
      (0, __eqDeps.renderResultsViews)();

      document.getElementById('btn-start-batch')?.classList.add('opacity-50', 'pointer-events-none');
      document.getElementById('btn-stop-batch')?.classList.remove('hidden');
      const progBox = document.getElementById('batch-progress-box');
      const progLbl = document.getElementById('batch-progress-label');
      const progPct = document.getElementById('batch-progress-pct');
      const progBar = document.getElementById('batch-progress-bar');
      const failBox = document.getElementById('batch-error-summary');
      progBox?.classList.remove('hidden');
      if (failBox) { failBox.classList.add('hidden'); failBox.textContent = ''; }

      const startedMs = Date.now();
      try {
        if (progLbl) progLbl.textContent = `Carregando referência BTCUSDT (${__eqDeps.STATE.tf.toUpperCase()} • ${__eqDeps.STATE.leverage}x)...`;
        if (progPct) progPct.textContent = '4%';
        if (progBar) progBar.style.width = '4%';

        const [btcData] = await Promise.all([
          fetchKlinesWithFallback('BTCUSDT', __eqDeps.STATE.tf, __eqDeps.STATE.limit),
          Object.keys(__eqDeps.STATE.liveFundingMap).length ? Promise.resolve() : (0, __eqDeps.syncLiveFundingMap)()
        ]);
        const btcRaw = btcData.raw;
        if (!Array.isArray(btcRaw) || btcRaw.length < 35) {
          throw new Error('Não foi possível carregar o BTC de referência. ' + (btcData.reason || 'Fontes de candles indisponíveis.'));
        }
        const btcCandles = btcRaw.map(__eqDeps.mapKline);
        if (btcCandles.length) {
          const btcPill = document.getElementById('btc-price-pill');
          if (btcPill) btcPill.textContent = '$' + (0, __eqDeps.fmtPrice)(btcCandles[btcCandles.length - 1].close);
        }

        const derivPeriod = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' }[__eqDeps.STATE.tf] || '15m';
        const savedDna = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];

        for (let offset = 0; offset < symbols.length; offset += __eqDeps.STATE.concurrency) {
          if (__eqDeps.STATE.abortFlag) break;
          const chunk = symbols.slice(offset, offset + __eqDeps.STATE.concurrency);
          const pct = Math.round((Math.min(symbols.length, offset + chunk.length) / symbols.length) * 100);
          if (progLbl) progLbl.textContent = `Turbo ${__eqDeps.STATE.concurrency}x (${__eqDeps.STATE.leverage}x): [${chunk.join(', ')}]`;
          if (progPct) progPct.textContent = `${pct}%`;
          if (progBar) progBar.style.width = `${pct}%`;

          const chunkRes = await Promise.all(chunk.map(async (sym) => {
            try {
              const item = await (0, __eqDeps.evaluateSingleSymbolInBatch)(sym, btcRaw, btcCandles, derivPeriod, savedDna, btcData.source);
              return { symbol: sym, item: item, error: null };
            } catch (error) {
              return { symbol: sym, item: null, error: error && error.message ? error.message : String(error || 'Falha desconhecida') };
            }
          }));
          for (const result of chunkRes) {
            if (result.item) __eqDeps.STATE.results.push(result.item);
            else __eqDeps.STATE.failedSymbols.push({ symbol: result.symbol, reason: result.error || 'Sem resultado' });
          }
          if (failBox && __eqDeps.STATE.failedSymbols.length) {
            failBox.classList.remove('hidden');
            failBox.textContent = 'Sem análise (' + __eqDeps.STATE.failedSymbols.length + '): ' +
              __eqDeps.STATE.failedSymbols.slice(0, 8).map((x) => x.symbol + ' — ' + x.reason).join(' | ') +
              (__eqDeps.STATE.failedSymbols.length > 8 ? ' | +' + (__eqDeps.STATE.failedSymbols.length - 8) + ' outras' : '');
          }

          (0, __eqDeps.renderBatchKpis)();
          (0, __eqDeps.renderEquityCurveCanvas)();
          (0, __eqDeps.renderResultsViews)();
          await new Promise((r) => setTimeout(r, 0));
        }

        const sec = ((Date.now() - startedMs) / 1000).toFixed(1);
        const failed = __eqDeps.STATE.failedSymbols.length;
        const stopped = Boolean(__eqDeps.STATE.abortFlag);
        if (__eqDeps.STATE.results.length) {
          (0, __eqDeps.showToast)(
            '✅ Lote ' + (stopped ? 'interrompido' : 'concluído') + ' em ' + sec + 's: ' +
            __eqDeps.STATE.results.length + '/' + symbols.length + ' moedas · ' + failed + ' falhas.',
            failed ? 'info' : 'ok'
          );
        } else {
          const firstReason = __eqDeps.STATE.failedSymbols[0]?.reason || 'Histórico insuficiente ou API indisponível.';
          (0, __eqDeps.showToast)('LAB sem resultados: ' + firstReason, 'err');
        }
      } catch (error) {
        const reason = error && error.message ? error.message : String(error || 'Falha desconhecida');
        if (progLbl) progLbl.textContent = 'Falha no Backtest: ' + reason;
        if (failBox) { failBox.classList.remove('hidden'); failBox.textContent = reason; }
        (0, __eqDeps.showToast)('LAB: ' + reason, 'err');
      } finally {
        __eqDeps.STATE.running = false;
        document.getElementById('btn-start-batch')?.classList.remove('opacity-50', 'pointer-events-none');
        document.getElementById('btn-stop-batch')?.classList.add('hidden');
        setTimeout(() => progBox?.classList.add('hidden'), 1800);
      }
    }

    return { refreshVaultAndMasterUI, renderVaultModalList, pickBestMatchingStrategy, evaluateSingleSymbolInBatch, runBatchBacktest };
  };
})(window);

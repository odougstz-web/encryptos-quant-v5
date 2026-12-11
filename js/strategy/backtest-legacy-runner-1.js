(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyRunner1 = function (__eqDeps) {

function refreshVaultAndMasterUI() {
      const engine = window.EncryptosBacktestEngine;
      if (!engine) return;

      const vault = typeof engine.loadSavedDnaSpecs === 'function' ? engine.loadSavedDnaSpecs() : [];
      const master = typeof engine.getGlobalPanelStrategy === 'function' ? engine.getGlobalPanelStrategy() : null;
      const optGrp = document.getElementById('optgrp-saved-vault');
      const cntPill = document.getElementById('vault-count-pill');
      if (cntPill) cntPill.textContent = `(${vault.length})`;

      if (optGrp) {
        optGrp.innerHTML = vault.length
          ? vault.map((sp) => `<option value="VAULT:${sp.id}">${sp.name}${sp.netReturnPct !== null && sp.netReturnPct !== undefined ? ` (${sp.netReturnPct >= 0 ? '+' : ''}${sp.netReturnPct}%)` : ''}</option>`).join('')
          : '<option value="AUTO" disabled>(Nenhuma salva ainda — clique em 🌐 Replicar ou 🧬 DNA)</option>';
      }

      const bar = document.getElementById('panel-master-bar');
      const nameEl = document.getElementById('panel-master-name');
      if (bar && nameEl) {
        if (master) {
          bar.classList.remove('hidden');
          nameEl.textContent = `${master.name}${master.originSymbol ? ` [Origem: ${master.originSymbol}]` : ''}`;
        } else {
          bar.classList.add('hidden');
        }
      }
    }

function renderVaultModalList() {
      const box = document.getElementById('vault-list-box');
      const engine = window.EncryptosBacktestEngine;
      if (!box || !engine) return;
      const vault = engine.loadSavedDnaSpecs ? engine.loadSavedDnaSpecs() : [];
      const master = engine.getGlobalPanelStrategy ? engine.getGlobalPanelStrategy() : null;

      if (!vault.length) {
        box.innerHTML = '<div class="text-center text-[#7c8b9e] py-6 bg-terminal-950 rounded-xl border border-terminal-800">Nenhuma estratégia salva no Cofre ainda. Rode um lote e clique em <strong>🌐 Replicar</strong> ou <strong>🧬 Refinar DNA</strong>!</div>';
        return;
      }

      box.innerHTML = vault.map((sp) => {
        const isMaster = master && master.id === sp.id;
        return `
          <div class="bg-terminal-950 border ${isMaster ? 'border-[#00d992]/60' : 'border-terminal-800'} rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                ${isMaster ? '<span class="px-1.5 py-0.5 rounded bg-[#00d992] text-[#090c10] font-extrabold text-[9px]">MESTRE</span>' : ''}
                <strong class="text-white truncate">${sp.name}</strong>
              </div>
              <div class="text-[10px] text-[#7c8b9e] mt-0.5">
                Regra: <span class="text-[#38bdf8]">${sp.baseRuleId}</span> · Surf: <span class="text-[#c084fc]">${sp.riskPid}</span>
                ${sp.gateIds?.length ? ` · Filtros DNA: <span class="text-[#f5b700]">${sp.gateIds.length}</span>` : ''}
                ${sp.winRate !== null ? ` · Win: <strong class="text-white">${sp.winRate}%</strong>` : ''}
                ${sp.netReturnPct !== null ? ` · Net: <strong class="text-[#00d992]">${sp.netReturnPct >= 0 ? '+' : ''}${sp.netReturnPct}%</strong>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-vault-pin="${sp.id}" class="px-2.5 py-1 rounded-lg ${isMaster ? 'bg-[#00d992]/20 text-[#00d992]' : 'bg-[#c084fc]/20 text-[#e9d5ff]'} font-bold text-[10px]">
                ${isMaster ? '✓ Fixada' : '🌐 Fixar Mestre'}
              </button>
              <button type="button" data-vault-del="${sp.id}" class="px-2 py-1 rounded-lg bg-[#ff4d6d]/15 text-[#ff4d6d] font-bold text-[10px]">🗑️</button>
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
        const foundVault = optRes.strategies.find((s) => s.id === vid || s.strategy?.dnaSpec?.id === vid);
        if (foundVault) {
          const lv = (engine && typeof engine.evaluateLiveStatus === 'function' && features?.length)
            ? engine.evaluateLiveStatus(foundVault, features, ctx)
            : optRes.liveStatus;
          return { ...optRes, best: foundVault, liveStatus: lv };
        }
      }

      if (__eqDeps.STATE.ruleLock === 'AUTO' && __eqDeps.STATE.surfLock === 'AUTO') return optRes;
      if (__eqDeps.STATE.ruleLock === 'PANEL_MASTER') return optRes;

      const matching = optRes.strategies.filter((s) => {
        const ruleOk = __eqDeps.STATE.ruleLock === 'AUTO' ||
          s.strategy?.ruleId === __eqDeps.STATE.ruleLock ||
          (__eqDeps.STATE.ruleLock === 'IGN_DECISION_ZONE_RELEASE' && s.strategy?.ruleId === 'IGN_DECISION_RELEASE_BOTH');
        const surfOk = __eqDeps.STATE.surfLock === 'AUTO' || s.strategy?.riskPid === __eqDeps.STATE.surfLock;
        return ruleOk && surfOk;
      });

      if (!matching.length) return optRes;
      const chosen = matching[0];
      const liveStatus = (engine && typeof engine.evaluateLiveStatus === 'function' && features?.length)
        ? engine.evaluateLiveStatus(chosen, features, ctx)
        : optRes.liveStatus;

      return { ...optRes, best: chosen, liveStatus };
    }

async function evaluateSingleSymbolInBatch(sym, btcRaw, btcCandles, derivPeriod, savedDna) {
      const engine = window.EncryptosBacktestEngine;
      let klRaw = sym === 'BTCUSDT' && btcRaw
        ? btcRaw
        : await (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${__eqDeps.STATE.tf}&limit=${__eqDeps.STATE.limit}`);
      if (!Array.isArray(klRaw) || klRaw.length < 35) {
        klRaw = await (0, __eqDeps.fetchJson)(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${__eqDeps.STATE.tf}&limit=${__eqDeps.STATE.limit}`);
      }
      if (!Array.isArray(klRaw) || klRaw.length < 35) return null;

      const [oiRaw, lsrRaw] = await Promise.all([
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${derivPeriod}&limit=250`),
        (0, __eqDeps.fetchJson)(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${derivPeriod}&limit=250`)
      ]);

      const candles = klRaw.map(__eqDeps.mapKline);
      const oiPoints = Array.isArray(oiRaw)
        ? oiRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value))
        : [];
      const lsrPoints = Array.isArray(lsrRaw)
        ? lsrRaw.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value))
        : [];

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
        symbol: sym,
        price: candles[candles.length - 1].close,
        tps1m: Number((lastFeat?.tpsNow ?? 0).toFixed(1)),
        tpsRatio: Number((lastFeat?.tpsJumpRatio ?? 1).toFixed(2)),
        maxTrdLvl: lastFeat?.trdLvl ?? 0,
        effOiTrend: Number((lastFeat?.oiGreenBull ? 1.2 : -0.4).toFixed(2)),
        lsrCurr: lsrPoints.length ? Number(lsrPoints[lsrPoints.length - 1].value.toFixed(2)) : null,
        effLsrTrend: Number((lastFeat?.lsrGreenBull ? -1.2 : 0.4).toFixed(2)),
        exp5m: Number((lastFeat?.exp ?? 0).toFixed(1)),
        expBtc5m: Number((lastFeat?.expBtc ?? 0).toFixed(1)),
        rsi5m: Number((lastFeat?.rsi ?? 50).toFixed(0)),
        maxRange: Math.max(lastFeat?.rangeLvl ?? 0, lastFeat?.preMaxRangeLvl ?? 0),
        isSniperCandidate: Boolean(lastFeat?.boxSweepReclaimUp || lastFeat?.heldHigherLowVsBtc),
        pillars: opt.liveStatus?.pillars || { p1: lastFeat?.p1L || 0, p2: lastFeat?.p2L || 0, p3: lastFeat?.p3L || 0, p4: lastFeat?.p4L || 0 },
        ignitionLong: opt.liveStatus?.scoreLong || lastFeat?.ignitionScoreLong || 0
      };

      const oosIdx = Math.floor(candles.length * 0.70);
      return {
        symbol: sym,
        tf: __eqDeps.STATE.tf,
        lastPrice: candles[candles.length - 1].close,
        firstTime: candles[0].time,
        oosTime: candles[oosIdx]?.time || candles[0].time,
        heldHigherLowVsBtc: Boolean(lastFeat?.heldHigherLowVsBtc),
        boxSweepReclaimUp: Boolean(lastFeat?.boxSweepReclaimUp),
        fromCloudFeed: Boolean(opt.features?.dataFeedMeta?.mtf?.fromCloud || liveCloudSnap),
        best: opt.best,
        liveStatus: opt.liveStatus,
        scanner: scanSnap
      };
    }

    return { refreshVaultAndMasterUI, renderVaultModalList, pickBestMatchingStrategy, evaluateSingleSymbolInBatch };
  };
})(window);

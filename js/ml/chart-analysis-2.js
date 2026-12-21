(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartAnalysis2 = function (__eqDeps) {

    const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
    const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

    function safeNum(v, dec = 4) {
      const n = Number(v);
      return Number.isFinite(n) ? Number(n.toFixed(dec)) : null;
    }

    function scalarLast(v) {
      if (Array.isArray(v)) {
        if (!v.length) return null;
        const last = v[v.length - 1];
        return safeNum(Array.isArray(last) ? last[last.length - 1] : last, 4);
      }
      return safeNum(v, 4);
    }

    function getCloudCfg() {
      const base = { dbUrl: DEFAULT_CLOUD_URL, authSecret: '' };
      try {
        const saved = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (saved && typeof saved === 'object') {
          const url = String(saved.dbUrl || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
          return {
            dbUrl: url.startsWith('http') ? url : DEFAULT_CLOUD_URL,
            authSecret: String(saved.authSecret || '').trim()
          };
        }
      } catch (_) {}
      return base;
    }

    async function fetchFbNode(cfg, nodePath, timeoutMs = 4200) {
      if (!cfg?.dbUrl) return null;
      const clean = String(nodePath || '').replace(/^\/+/, '');
      const authQ = cfg.authSecret ? `?auth=${encodeURIComponent(cfg.authSecret)}` : '';
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const res = await fetch(`${cfg.dbUrl}/encryptos_v5/${clean}.json${authQ}`, {
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    function extractBarSnapshot(f) {
      if (!f || typeof f !== 'object') return null;
      return {
        timeSec: safeNum(f.time, 0),
        timeIso: Number.isFinite(Number(f.time)) ? new Date(Number(f.time) * 1000).toISOString() : null,
        open: safeNum(f.open, 6),
        high: safeNum(f.high, 6),
        low: safeNum(f.low, 6),
        close: safeNum(f.close, 6),
        rsi: safeNum(f.rsi, 2),
        atr: safeNum(f.atr, 6),
        distFromBaseAtr: safeNum(f.distFromBaseAtr, 2),
        distFromTopAtr: safeNum(f.distFromTopAtr, 2),
        exp: safeNum(f.exp, 2),
        expBtc: safeNum(f.expBtc, 2),
        ema: safeNum(f.ema, 2),
        tpsNow: safeNum(f.tpsNow ?? f.effectiveTpsDisplay, 2),
        tpsJumpRatio: safeNum(f.tpsJumpRatio, 2),
        trdLvl: safeNum(f.trdLvl, 0),
        hftIgnited: Boolean(f.hftIgnited),
        takerBuyPct: safeNum(f.takerBuyPct, 2),
        cvdImb4Pct: safeNum(f.cvdImb4Pct, 2),
        cvdBullConfirmed: Boolean(f.cvdBullConfirmed),
        cvdBearConfirmed: Boolean(f.cvdBearConfirmed),
        oiNow: safeNum(f.oiNow, 2),
        oiTrend: safeNum(f.oiTrend ?? f.oiChangePct, 2),
        lsr: safeNum(f.lsr ?? f.lsrNow, 3),
        lsrTrend: safeNum(f.lsrTrend, 2),
        rangeLvl: safeNum(f.rangeLvl, 0),
        macroRangeLvl: safeNum(f.macroRangeLvl, 0),
        coilDurationBars: safeNum(f.coilDurationBars, 0),
        inDecisionZone: Boolean(f.inDecisionZone),
        inDeadMidBox: Boolean(f.inDeadMidBox),
        boxHigh: safeNum(f.boxHigh, 6),
        boxLow: safeNum(f.boxLow, 6),
        boxBreakoutUp: Boolean(f.boxBreakoutUp),
        boxSweepReclaimUp: Boolean(f.boxSweepReclaimUp),
        rangeReleaseUp: Boolean(f.rangeReleaseUp),
        upperWickPct: safeNum(f.upperWickPct !== undefined ? f.upperWickPct * 100 : null, 1),
        lowerWickPct: safeNum(f.lowerWickPct !== undefined ? f.lowerWickPct * 100 : null, 1),
        noBullRejectWick: f.noBullRejectWick !== undefined ? Boolean(f.noBullRejectWick) : null,
        volRatio: safeNum(f.volRatio, 2),
        btcRegimeOkBull: f.btcRegimeOkBull !== undefined ? Boolean(f.btcRegimeOkBull) : null,
        corridorRR: safeNum(f.corridorRR, 2)
      };
    }

    function extractEassetsSnapshot(coinObj) {
      if (!coinObj || typeof coinObj !== 'object') return null;
      return {
        price: scalarLast(coinObj['price:1m'] ?? coinObj.price),
        chg1D: scalarLast(coinObj['price_change:1D'] ?? coinObj.price_change_24h),
        oi5m: scalarLast(coinObj['oi:5m'] ?? coinObj.oi),
        oiTrend5m: scalarLast(coinObj['oi_trend:5m'] ?? coinObj.oi_trend),
        oiTrend4h: scalarLast(coinObj['oi_trend:4h']),
        lsr5m: scalarLast(coinObj['lsr:5m'] ?? coinObj.lsr),
        lsrTrend5m: scalarLast(coinObj['lsr_trend:5m'] ?? coinObj.lsr_trend),
        tps1m: scalarLast(coinObj['trades_second:1m'] ?? coinObj.trades_second),
        tps5m: scalarLast(coinObj['trades_second:5m']),
        tps30m: scalarLast(coinObj['trades_second:30m']),
        tpsRatio: safeNum(coinObj.__tpsRatio, 2),
        exp5m: scalarLast(coinObj['exp:5m']),
        exp15m: scalarLast(coinObj['exp:15m']),
        expBtc5m: scalarLast(coinObj['exp_btc:5m']),
        expBtc15m: scalarLast(coinObj['exp_btc:15m']),
        expBtc1h: scalarLast(coinObj['exp_btc:1h']),
        rsi5m: scalarLast(coinObj['rsi:5m']),
        rsi15m: scalarLast(coinObj['rsi:15m']),
        range5m: scalarLast(coinObj['range_level:5m']),
        range15m: scalarLast(coinObj['range_level:15m']),
        range1h: scalarLast(coinObj['range_level:1h']),
        range4h: scalarLast(coinObj['range_level:4h']),
        stage: safeNum(coinObj.__stage, 0),
        stageScore: safeNum(coinObj.__stageScore, 0)
      };
    }

    function normalizeDecisionLogList(rawLog) {
      if (!rawLog) return [];
      const arr = Array.isArray(rawLog)
        ? rawLog
        : (Array.isArray(rawLog.entries)
          ? rawLog.entries
          : (Array.isArray(rawLog.items)
            ? rawLog.items
            : (typeof rawLog === 'object' ? Object.values(rawLog) : [])));
      return arr.filter((x) => x && typeof x === 'object');
    }

    function openIosSafeCopyModal(title, payloadText, fileName) {
      let modal = document.getElementById('eq-sync-copy-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'eq-sync-copy-modal';
        modal.className = 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-2 sm:p-4 font-mono';
        modal.addEventListener('click', (ev) => {
          if (ev.target === modal) modal.classList.add('hidden');
        });
        document.body.appendChild(modal);
      }

      modal.innerHTML = `
        <div class="w-full max-w-2xl bg-[#0c0c0e] border border-[#32323b] rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl text-[#f4f4f5] pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div class="flex items-center justify-between gap-2 border-b border-[#232329] pb-2">
            <strong class="text-xs sm:text-sm text-white truncate">${(0, __eqDeps.escapeHtml)(title)}</strong>
            <button id="eq-sync-copy-close" type="button" class="w-8 h-8 rounded-xl bg-[#141418] text-[#8a8a95] hover:text-white font-bold text-xs">✕</button>
          </div>
          <textarea id="eq-sync-copy-ta" readonly rows="11"
            class="w-full rounded-xl bg-[#050506] border border-[#232329] p-2.5 text-[16px] sm:text-[11px] leading-relaxed text-[#e4e4e7] outline-none select-text"></textarea>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <button id="eq-sync-copy-dl" type="button" class="px-3 py-2.5 rounded-xl bg-[#141418] hover:bg-[#232329] border border-[#32323b] text-[#d4d4d8] font-bold text-xs">
              ⬇️ Baixar .JSON
            </button>
            <button id="eq-sync-copy-now" type="button" class="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-xs shadow-lg active:scale-95 transition">
              📋 Copiar Tudo Agora
            </button>
          </div>
        </div>
      `;

      const ta = document.getElementById('eq-sync-copy-ta');
      if (ta) ta.value = payloadText;
      modal.classList.remove('hidden');

      document.getElementById('eq-sync-copy-close')?.addEventListener('click', () => modal.classList.add('hidden'));

      document.getElementById('eq-sync-copy-now')?.addEventListener('click', () => {
        let copied = false;
        try {
          if (ta) {
            ta.focus();
            ta.select();
            ta.setSelectionRange(0, ta.value.length);
            copied = document.execCommand('copy');
          }
        } catch (_) {}
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(payloadText).then(() => {
            (0, __eqDeps.showToast)('✅ Raio-X copiado! Cole no chat para analisarmos.', 'ok');
            modal.classList.add('hidden');
          }).catch(() => {
            if (copied) {
              (0, __eqDeps.showToast)('✅ Raio-X copiado! Cole no chat para analisarmos.', 'ok');
              modal.classList.add('hidden');
            } else {
              (0, __eqDeps.showToast)('Selecione o texto acima e toque em Copiar.', 'info');
            }
          });
        } else if (copied) {
          (0, __eqDeps.showToast)('✅ Raio-X copiado! Cole no chat para analisarmos.', 'ok');
          modal.classList.add('hidden');
        }
      });

      document.getElementById('eq-sync-copy-dl')?.addEventListener('click', () => {
        const blob = new Blob([payloadText], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || 'encryptos_chart_sync.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1200);
      });
    }

    function paperCycleEvidence(radar,symbol,now=Date.now()) {
      if(!Number.isFinite(radar?.ts)||now-radar.ts<0||now-radar.ts>120000)
        return {status:'CYCLE_UNAVAILABLE'};
      const ranks=radar.sweepContext?.bySymbol?.[symbol];
      const cover=radar.scanCoverage?.bySymbol?.[symbol];
      const queued=(Array.isArray(radar.scannedQueue)?radar.scannedQueue:[]).find(x=>(x?.symbol||x?.s)===symbol);
      const journal=(Array.isArray(radar.entryJournal)?radar.entryJournal:[]).find(x=>x?.symbol===symbol);
      const k=cover?.paperKlines;
      const status=journal?.ledgerConfirmed===true && journal.positionId?'PAPER_OPEN_CONFIRMED':
        cover?.status==='DATA_UNAVAILABLE'||queued?.verdict==='DATA_UNAVAILABLE'||journal?.stage==='DATA_UNAVAILABLE'?'DATA_UNAVAILABLE':
        journal?.stage==='EXECUTION_BLOCKED'?'EXECUTION_BLOCKED':
        queued?.verdict||cover?.status||(ranks?.rank5?'RANKED_NO_REPORT':'NOT_IN_SNAPSHOT');
      return {status,rank10:ranks?.rank10??null,rank5:ranks?.rank5??null,
        reason:status==='DATA_UNAVAILABLE'?cover?.reason??journal?.reason??queued?.vetoReason??null:
          status==='EXECUTION_BLOCKED'?journal.reason??null:cover?.reason??null,
        closedCandles:k?.closedCandles??null,requiredClosedCandles:k?.requiredClosedCandles??null,
        positionId:status==='PAPER_OPEN_CONFIRMED'?journal.positionId:null};
    }

    async function copyChartSyncDiagnostics() {
      const sym = String(__eqDeps.STATE.symbol || 'BTCUSDT').toUpperCase();
      const tf = String(__eqDeps.STATE.tf || '15m').toLowerCase();
      const eng = window.EncryptosBacktestEngine;
      const cur = __eqDeps.STATE.aiCurrent || {};
      const st = __eqDeps.STATE.aiStats || {};
      const plan = cur.livePlan || cur.tacticalPlan || null;
      const currentStrat = (__eqDeps.STATE.aiStrategies || []).find((s) => s.id === __eqDeps.STATE.aiSelectedStratId)
        || __eqDeps.STATE.aiOptResult?.best
        || null;
      const feats = Array.isArray(__eqDeps.STATE.aiOptResult?.features) ? __eqDeps.STATE.aiOptResult.features : [];
      const closedBar = feats.length >= 2 ? extractBarSnapshot(feats[feats.length - 2]) : null;
      const openBar = feats.length >= 1 ? extractBarSnapshot(feats[feats.length - 1]) : null;

      (0, __eqDeps.showToast)(`⏳ Cruzando Gráfico × Bot Nuvem para ${sym}...`, 'info');

      const cfg = getCloudCfg();
      const [radarNode, decisionLogNode, tgStateNode, mlBrainNode] = await Promise.all([
        fetchFbNode(cfg, 'desk_live_radar'),
        fetchFbNode(cfg, 'bot_decision_log'),
        fetchFbNode(cfg, 'telegram_cloud_state'),
        fetchFbNode(cfg, 'ml_brain_live')
      ]);

      const radarQueue = Array.isArray(radarNode?.scannedQueue) ? radarNode.scannedQueue : [];
      const radarCoin = radarQueue.find((x) => String(x?.symbol || x?.s || '').toUpperCase() === sym) || null;
      const logList = normalizeDecisionLogList(decisionLogNode);
      const coinBlackboxLogs = logList
        .filter((x) => String(x.symbol || x.sym || x.s || '').toUpperCase() === sym)
        .slice(-8);

      const tgWatching = tgStateNode?.watching?.[sym] || null;
      const tgCooldownSec = tgStateNode?.cooldownBySym?.[sym] || null;
      const tgHistoryCoin = (Array.isArray(tgStateNode?.history) ? tgStateNode.history : [])
        .filter((h) => String(h?.symbol || '').toUpperCase() === sym)
        .slice(-3);

      const easRaw = __eqDeps.STATE.eassetsMap?.[sym]
        || window.EncryptosCloudSync?.getCoinSnapshot?.(sym)
        || null;

      const reasonsList = Array.isArray(cur.reasons) ? cur.reasons : [];
      const detectedVetos = [];
      if (Array.isArray(cur.vetoReasons)) detectedVetos.push(...cur.vetoReasons);
      if (Array.isArray(cur.vetoes)) detectedVetos.push(...cur.vetoes);
      if (cur.blockedBy) detectedVetos.push(String(cur.blockedBy));
      for (const r of reasonsList) {
        if (/veto|bloq|recus|falh|meio da caixa|exaust|abaixo|negativ|curto|sem entrada|trap/i.test(String(r))) {
          detectedVetos.push(String(r));
        }
      }

      const syncAlerts = [];
      const botTf = radarNode?.activeConfig?.engineTf ? String(radarNode.activeConfig.engineTf).toLowerCase() : null;
      if (botTf && botTf !== tf) {
        syncAlerts.push(`TF divergente: Gráfico em ${tf.toUpperCase()} vs Bot Nuvem em ${botTf.toUpperCase()}`);
      }
      const chartEngVer = String(eng?.VERSION || 'N/A');
      const botEngVer = radarNode?.engineInfo?.version ? String(radarNode.engineInfo.version) : null;
      if (botEngVer && chartEngVer !== 'N/A' && botEngVer !== chartEngVer) {
        syncAlerts.push(`Versão Engine divergente: Gráfico v${chartEngVer} vs Bot Nuvem v${botEngVer}`);
      }
      const paper=paperCycleEvidence(radarNode,sym);
      const spot=paper.rank5?'Top '+paper.rank5+' da fila Paper':paper.rank10?'Top '+paper.rank10+' da triagem':'Paper';
      if(paper.status==='CYCLE_UNAVAILABLE')syncAlerts.push('Paper: sem ciclo recente para comparar.');
      else if(paper.status==='DATA_UNAVAILABLE'){
        const bars=Number.isInteger(paper.closedCandles)&&Number.isInteger(paper.requiredClosedCandles)
          ? ' · '+paper.closedCandles+'/'+paper.requiredClosedCandles+' velas fechadas':'';
        syncAlerts.push(sym+' · '+spot+' · dados indisponíveis'+bars+'; gatilho não avaliado.');
      } else if(paper.status==='EXECUTION_BLOCKED')
        syncAlerts.push(sym+' · Paper: execução não confirmada ('+(paper.reason||'bloqueio de execução')+').');
      else if(!radarCoin && !tgWatching && paper.status!=='PAPER_OPEN_CONFIRMED'){
        syncAlerts.push(sym+' · '+(paper.rank5?'selecionada, sem parecer neste ciclo':paper.rank10
          ? 'na triagem, fora da fila ativa neste ciclo':'fora da fila ativa neste ciclo'));
      } else if (radarCoin?.verdict==='VETOED' && cur.directTrigger) {
        const botVeto = radarCoin.vetoReason || radarCoin.veto || radarCoin.reason || 'motivo não registrado';
        syncAlerts.push(`DIVERGÊNCIA: Gráfico deu GATILHO AO VIVO mas Bot Nuvem vetou (${botVeto})`);
      }
      if (closedBar && (closedBar.tpsJumpRatio === 1 || closedBar.expBtc === 0 || closedBar.oiTrend === null)) {
        syncAlerts.push('Atenção dados na vela fechada: TPS=1.00x, EXP_BTC=0 ou OI ausente (verificar fallback Perp-Only)');
      }

      const recentSignals = (__eqDeps.STATE.aiSignals || []).slice(-6).map((sg) => ({
        timeSec: safeNum(sg.entryTime ?? sg.time, 0),
        side: sg.side || null,
        entry: safeNum(sg.entryPrice ?? sg.entry, 6),
        stop: safeNum(sg.stopPrice ?? sg.stop, 6),
        exit: safeNum(sg.exitPrice, 6),
        netPct: safeNum(sg.netPct ?? sg.roePct, 2),
        mfePct: safeNum(sg.mfePct, 2),
        maePct: safeNum(sg.maePct, 2),
        exitReason: sg.exitReason || sg.reason || null
      }));

      const report = {
        schema: 'encryptos.chart.sync_audit.v1',
        exportedAt: new Date().toISOString(),
        symbol: sym,
        tf,
        chartEngine: {
          version: chartEngVer,
          mode: __eqDeps.STATE.aiMode,
          config: {
            leverage: __eqDeps.STATE.aiLeverage,
            stopMode: __eqDeps.STATE.aiStopMode,
            stopFixedPct: __eqDeps.STATE.aiStopFixedPct,
            beTriggerPct: __eqDeps.STATE.aiBeTriggerPct
          },
          selectedStrategy: currentStrat ? {
            id: currentStrat.id,
            ruleId: currentStrat.strategy?.ruleId || null,
            name: currentStrat.strategy?.name || null,
            riskPid: currentStrat.strategy?.riskPid || null,
            stopLabel: currentStrat.strategy?.stopLabel || null
          } : null,
          backtestStats: {
            totalExec: safeNum(st.totalExec, 0),
            winRate: safeNum(st.winRate, 1),
            netReturnPct: safeNum(st.netReturnPct, 2),
            oosNetPct: safeNum(st.oosNetPct, 2),
            profitFactor: safeNum(st.profitFactor, 2),
            maxWavePct: safeNum(st.maxWavePct, 2),
            maxDrawdownPct: safeNum(st.maxDrawdownPct, 2)
          },
          liveVerdict: {
            wouldEnterNow: Boolean(cur.directTrigger),
            statusLabel: cur.directTrigger ? 'GATILHO_AO_VIVO' : (cur.decisionZone?.label || 'AGUARDANDO_OU_VETADO'),
            side: cur.side || plan?.side || null,
            scoreLong: safeNum(cur.scoreLong, 1),
            scoreShort: safeNum(cur.scoreShort, 1),
            sixPillarsCount: safeNum(cur.sixPillarsCount, 0),
            mlProbPct: safeNum(cur.mlProb ?? cur.realMlProb, 1),
            decisionZone: cur.decisionZone || null,
            detectedVetos: Array.from(new Set(detectedVetos)),
            reasons: reasonsList
          },
          plan: plan ? {
            side: plan.side,
            entry: safeNum(plan.entry, 6),
            stop: safeNum(plan.stop, 6),
            stopLabel: plan.stopLabel || null,
            liq1: safeNum(plan.liq1, 6),
            liq2: safeNum(plan.liq2, 6),
            target: safeNum(plan.target, 6)
          } : null,
          lastClosedBar: closedBar,
          currentOpenBar: openBar,
          recentSignals
        },
        eassetsSnapshot: extractEassetsSnapshot(easRaw),
        cloudBotSync: {
          radarTsIso: radarNode?.ts ? new Date(Number(radarNode.ts)).toISOString() : null,
          botActive: radarNode?.botActive ?? null,
          botEngineInfo: radarNode?.engineInfo || null,
          botActiveConfig: radarNode?.activeConfig || null,
          btcRegime: radarNode?.btcRegime || null,
          radarCoinEntry: radarCoin,
          paperCycleEvidence: paper,
          watchingPosition: tgWatching,
          cooldownUntilSec: tgCooldownSec,
          recentBotHistory: tgHistoryCoin,
          blackboxDecisionsForCoin: coinBlackboxLogs,
          mlBrainLive: mlBrainNode ? {
            version: mlBrainNode.version || null,
            trainedIso: mlBrainNode.trainedIso || null,
            totalSamplesInDb: safeNum(mlBrainNode.totalSamplesInDb, 0),
            mlOosWinRatePct: safeNum(mlBrainNode.winModel?.mlOosWinRatePct, 1),
            oosLiftPct: safeNum(mlBrainNode.winModel?.oosLiftPct, 1)
          } : null
        },
        syncAlerts
      };

      const jsonText = JSON.stringify(report, null, 2);
      const fname = `sync_chart_${sym}_${tf}_${Date.now()}.json`;

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(jsonText);
          const alertNote = syncAlerts.length ? ` (${syncAlerts.length} alerta(s) de sincronia)` : ' (sem alertas)';
          (0, __eqDeps.showToast)(`📋 Raio-X ${sym} copiado${alertNote}! Cole no chat.`, 'ok');
          return;
        } catch (_) {
          // Safari iOS frequentemente bloqueia writeText após await fetch; abre modal 1-toque seguro
        }
      }
      openIosSafeCopyModal(`📋 Raio-X Sincronia — ${sym} (${tf.toUpperCase()})`, jsonText, fname);
    }

    function renderAiSidebar() {
      const box = document.getElementById('side-panel-ai');
      if (!box) return;

      const engVer = window.EncryptosBacktestEngine?.VERSION || '5.0.0';
      const neuralCard = document.getElementById('eq-neural-vault-card');
      let bodyWrap = document.getElementById('eq-ai-main-content');
      if (!bodyWrap) {
        bodyWrap = document.createElement('div');
        bodyWrap.id = 'eq-ai-main-content';
        bodyWrap.className = 'space-y-2.5';
        box.appendChild(bodyWrap);
      }
      if (neuralCard && neuralCard.nextSibling !== bodyWrap) {
        box.insertBefore(neuralCard, box.firstChild);
      }

      if (!__eqDeps.STATE.aiAnalyzed || !__eqDeps.STATE.aiCurrent || !__eqDeps.STATE.aiStats) {
        bodyWrap.innerHTML = `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3.5 space-y-2.5">
            <div class="text-xs font-extrabold text-white text-center">🤖 Motor IA v${(0, __eqDeps.escapeHtml)(String(engVer))} • 6 Pilares &amp; Fractal 16D</div>
            <div class="grid grid-cols-3 gap-1.5 text-[10px]">
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">Alavancagem</span>
                <select id="ai-pre-lev" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="1" ${__eqDeps.STATE.aiLeverage === 1 ? 'selected' : ''}>1x</option>
                  <option value="3" ${__eqDeps.STATE.aiLeverage === 3 ? 'selected' : ''}>3x</option>
                  <option value="5" ${__eqDeps.STATE.aiLeverage === 5 ? 'selected' : ''}>5x</option>
                  <option value="10" ${__eqDeps.STATE.aiLeverage === 10 ? 'selected' : ''}>10x</option>
                  <option value="20" ${__eqDeps.STATE.aiLeverage === 20 ? 'selected' : ''}>20x</option>
                </select>
              </div>
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">Stop Loss</span>
                <select id="ai-pre-stop" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="MARGIN_100" ${__eqDeps.STATE.aiStopMode === 'MARGIN_100' ? 'selected' : ''}>100% Marg.</option>
                  <option value="STRUCTURAL" ${__eqDeps.STATE.aiStopMode === 'STRUCTURAL' ? 'selected' : ''}>Estrutural</option>
                  <option value="FIXED_2" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 2 ? 'selected' : ''}>Fixo 2%</option>
                  <option value="FIXED_5" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 5 ? 'selected' : ''}>Fixo 5%</option>
                  <option value="FIXED_10" ${__eqDeps.STATE.aiStopMode === 'FIXED_PCT' && __eqDeps.STATE.aiStopFixedPct === 10 ? 'selected' : ''}>Fixo 10%</option>
                </select>
              </div>
              <div>
                <span class="text-[9px] text-[#8a8a95] block mb-0.5">0 a 0 (BE)</span>
                <select id="ai-pre-be" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                  <option value="5" ${__eqDeps.STATE.aiBeTriggerPct === 5 ? 'selected' : ''}>+5% ➔ 0x0</option>
                  <option value="3" ${__eqDeps.STATE.aiBeTriggerPct === 3 ? 'selected' : ''}>+3% ➔ 0x0</option>
                  <option value="8" ${__eqDeps.STATE.aiBeTriggerPct === 8 ? 'selected' : ''}>+8% ➔ 0x0</option>
                  <option value="0" ${__eqDeps.STATE.aiBeTriggerPct === 0 ? 'selected' : ''}>Auto Liq1</option>
                  <option value="-1" ${__eqDeps.STATE.aiBeTriggerPct === -1 ? 'selected' : ''}>Sem BE</option>
                </select>
              </div>
            </div>
            <button type="button" id="btn-side-run-ai" class="w-full py-2.5 rounded-xl bg-white hover:bg-[#e4e4e7] text-[#050506] font-extrabold text-xs shadow-lg">
              🤖 Ler ${__eqDeps.STATE.symbol} (${__eqDeps.STATE.tf.toUpperCase()} • ${__eqDeps.STATE.aiLeverage}x)
            </button>
          </div>
        `;
        document.getElementById('ai-pre-lev')?.addEventListener('change', (ev) => { __eqDeps.STATE.aiLeverage = Number(ev.target.value) || 10; (0, __eqDeps.renderAiSidebar)(); });
        document.getElementById('ai-pre-stop')?.addEventListener('change', (ev) => {
          const v = ev.target.value;
          if (v.startsWith('FIXED_')) { __eqDeps.STATE.aiStopMode = 'FIXED_PCT'; __eqDeps.STATE.aiStopFixedPct = Number(v.split('_')[1]) || 5; }
          else { __eqDeps.STATE.aiStopMode = v; }
        });
        document.getElementById('ai-pre-be')?.addEventListener('change', (ev) => { __eqDeps.STATE.aiBeTriggerPct = Number(ev.target.value); });
        document.getElementById('btn-side-run-ai')?.addEventListener('click', () => (0, __eqDeps.runAiAnalysis)(false));
        return;
      }

      const st = __eqDeps.STATE.aiStats;
      const cur = __eqDeps.STATE.aiCurrent;
      const plan = cur.livePlan || cur.tacticalPlan;
      const rep = __eqDeps.STATE.aiRefinementReport;
      const curStopVal = __eqDeps.STATE.aiStopMode === 'FIXED_PCT' ? `FIXED_${__eqDeps.STATE.aiStopFixedPct}` : __eqDeps.STATE.aiStopMode;
      const pillarsTag = Number.isFinite(cur.sixPillarsCount) ? `🏛️ ${cur.sixPillarsCount}/6 · ` : '';

      bodyWrap.innerHTML = `
        <div class="bg-terminal-950 border ${cur.directTrigger ? 'border-[#00ff88]/55' : 'border-terminal-800'} rounded-2xl p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${cur.directTrigger ? 'badge-great' : 'badge-neutral'}">
              ${cur.directTrigger ? '🚀 GATILHO AO VIVO' : (cur.decisionZone?.label || '⏳ AGUARDANDO')}
            </span>
            <strong class="text-xs font-extrabold ${(0, __eqDeps.scoreToneText)(cur.scoreLong)}">${pillarsTag}${cur.scoreLong}/100</strong>
          </div>

          <div class="grid grid-cols-2 gap-1.5 text-[10px] pt-1">
            <select id="ai-mode-sel" class="bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-white font-bold outline-none">
              <option value="IGNITION_LONG" ${__eqDeps.STATE.aiMode === 'IGNITION_LONG' ? 'selected' : ''}>🚀 Só Long</option>
              <option value="IGNITION_BOTH" ${__eqDeps.STATE.aiMode === 'IGNITION_BOTH' ? 'selected' : ''}>⚡ Long + Short</option>
            </select>
            <select id="ai-strat-sel" class="bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1 text-[#d4d4d8] font-bold outline-none truncate">
              ${__eqDeps.STATE.aiStrategies.slice(0, 28).map((s) => `
                <option value="${(0, __eqDeps.escapeHtml)(s.id)}" ${s.id === __eqDeps.STATE.aiSelectedStratId ? 'selected' : ''}>
                  ${(0, __eqDeps.escapeHtml)(s.strategy.name)} · ${(0, __eqDeps.escapeHtml)(s.strategy.stopLabel || '')} (${s.stats.totalExec || 0}t • ${(0, __eqDeps.fmtSigned)(s.stats.netReturnPct, 1, '%')})
                </option>
              `).join('')}
            </select>
          </div>

          <div class="grid grid-cols-3 gap-1.5 text-[10px]">
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">Alavancagem</span>
              <select id="ai-lev-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="1" ${__eqDeps.STATE.aiLeverage === 1 ? 'selected' : ''}>1x</option>
                <option value="2" ${__eqDeps.STATE.aiLeverage === 2 ? 'selected' : ''}>2x</option>
                <option value="3" ${__eqDeps.STATE.aiLeverage === 3 ? 'selected' : ''}>3x</option>
                <option value="5" ${__eqDeps.STATE.aiLeverage === 5 ? 'selected' : ''}>5x</option>
                <option value="10" ${__eqDeps.STATE.aiLeverage === 10 ? 'selected' : ''}>10x</option>
                <option value="20" ${__eqDeps.STATE.aiLeverage === 20 ? 'selected' : ''}>20x</option>
              </select>
            </div>
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">Stop Loss</span>
              <select id="ai-stop-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="MARGIN_100" ${curStopVal === 'MARGIN_100' ? 'selected' : ''}>100% Marg.</option>
                <option value="STRUCTURAL" ${curStopVal === 'STRUCTURAL' ? 'selected' : ''}>Estrutural</option>
                <option value="FIXED_2" ${curStopVal === 'FIXED_2' ? 'selected' : ''}>Fixo 2%</option>
                <option value="FIXED_3" ${curStopVal === 'FIXED_3' ? 'selected' : ''}>Fixo 3%</option>
                <option value="FIXED_5" ${curStopVal === 'FIXED_5' ? 'selected' : ''}>Fixo 5%</option>
                <option value="FIXED_10" ${curStopVal === 'FIXED_10' ? 'selected' : ''}>Fixo 10%</option>
              </select>
            </div>
            <div>
              <span class="text-[9px] text-[#8a8a95] block mb-0.5">0 a 0 (BE)</span>
              <select id="ai-be-sel" class="w-full bg-terminal-900 border border-terminal-700 rounded-lg px-1.5 py-1 text-white font-bold outline-none">
                <option value="5" ${__eqDeps.STATE.aiBeTriggerPct === 5 ? 'selected' : ''}>+5% ➔ 0x0</option>
                <option value="2" ${__eqDeps.STATE.aiBeTriggerPct === 2 ? 'selected' : ''}>+2% ➔ 0x0</option>
                <option value="3" ${__eqDeps.STATE.aiBeTriggerPct === 3 ? 'selected' : ''}>+3% ➔ 0x0</option>
                <option value="8" ${__eqDeps.STATE.aiBeTriggerPct === 8 ? 'selected' : ''}>+8% ➔ 0x0</option>
                <option value="10" ${__eqDeps.STATE.aiBeTriggerPct === 10 ? 'selected' : ''}>+10% ➔ 0x0</option>
                <option value="0" ${__eqDeps.STATE.aiBeTriggerPct === 0 ? 'selected' : ''}>Auto Liq1</option>
                <option value="-1" ${__eqDeps.STATE.aiBeTriggerPct === -1 ? 'selected' : ''}>Sem BE</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-4 gap-1 text-center bg-terminal-900 border border-terminal-800 rounded-xl p-2 text-[10px]">
            <div><span class="text-[9px] text-[#8a8a95] block">Win (${st.totalExec || 0}t)</span><strong class="${(0, __eqDeps.winRateToneText)(st.winRate)}">${st.winRate}%</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">${__eqDeps.STATE.aiLeverage > 1 ? `ROE ${__eqDeps.STATE.aiLeverage}x` : 'Líquido'}</span><strong class="${(0, __eqDeps.signedToneText)(st.netReturnPct, 25, 1, -1, -15)}">${(0, __eqDeps.fmtSigned)(st.netReturnPct, 1, '%')}</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">OOS 30%</span><strong class="${(0, __eqDeps.signedToneText)(st.oosNetPct, 10, 0.5, -0.5, -10)}">${(0, __eqDeps.fmtSigned)(st.oosNetPct, 1, '%')}</strong></div>
            <div><span class="text-[9px] text-[#8a8a95] block">Maior</span><strong class="${(0, __eqDeps.signedToneText)(st.maxWavePct, 30, 5, 0, -1)}">+${st.maxWavePct}%</strong></div>
          </div>

          ${rep ? `
            <div class="bg-terminal-900 border border-terminal-700 rounded-xl p-2 text-[10px] text-[#e4e4e7]">
              🧬 <strong class="text-white">DNA Refinado:</strong> ${rep.beforeWinRate}% ➔ <strong class="sem-great">${rep.afterWinRate}% Win</strong> (${(0, __eqDeps.fmtSigned)(rep.beforeNet, 1, '%')} ➔ <strong class="sem-great">${(0, __eqDeps.fmtSigned)(rep.afterNet, 1, '%')}</strong>)
            </div>
          ` : ''}

          <div class="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
            <button type="button" id="btn-ai-refine-dna" class="flex-1 py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold">
              🧬 Refinar DNA
            </button>
            <button type="button" id="btn-ai-pin-master" class="flex-1 py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#d4d4d8] font-bold">
              🌐 Fixar Mestre
            </button>
          </div>

          <button type="button" id="btn-ai-copy-sync" class="w-full py-2 px-2.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-[#00ff88]/45 text-[#00ff88] font-extrabold text-[10.5px] active:scale-[0.99] transition">
            📋 Copiar Raio-X Sincronia (Entradas &amp; Vetos)
          </button>
        </div>

        ${plan ? `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1.5 text-[10.5px]">
            <div class="font-extrabold text-white">🎯 PLANO DE SURF (${plan.side} • ${__eqDeps.STATE.aiLeverage}x)</div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">Entrada:</span><strong class="text-white">$${(0, __eqDeps.fmtPrice)(plan.entry)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">Stop (${plan.stopLabel || 'Estrut.'}):</span><strong class="sem-bad">$${(0, __eqDeps.fmtPrice)(plan.stop)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🛡️ ${plan.liq1Label || 'Liq 1 (BE)'}:</span><strong class="sem-good">$${(0, __eqDeps.fmtPrice)(plan.liq1)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🧲 Liq 2 (Pool):</span><strong class="sem-good">$${(0, __eqDeps.fmtPrice)(plan.liq2)}</strong></div>
            <div class="flex justify-between"><span class="text-[#8a8a95]">🌊 Surf Máximo:</span><strong class="sem-great">$${(0, __eqDeps.fmtPrice)(plan.target)}</strong></div>
            <div class="flex gap-1.5 pt-2">
              <button type="button" id="btn-ai-send-order" class="flex-1 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[10.5px]">
                🚀 Copiar &amp; Paper Bot
              </button>
              <button type="button" id="btn-ai-export-csv" class="px-2.5 py-2 rounded-xl bg-terminal-850 border border-terminal-700 text-[#d4d4d8] font-bold text-[10.5px]">
                ⬇️ CSV
              </button>
            </div>
          </div>
        ` : ''}

        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-3 space-y-1.5 text-[10px]">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-[#8a8a95] uppercase">Evidências na Vela Atual (v${(0, __eqDeps.escapeHtml)(String(engVer))})</span>
            <button type="button" id="btn-ai-copy-evid" class="px-2 py-0.5 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#e4e4e7] font-bold text-[9.5px]">
              📋 Copiar
            </button>
          </div>
          ${(cur.reasons || []).map((r) => `<div class="text-[#e4e4e7]">• ${(0, __eqDeps.escapeHtml)(r)}</div>`).join('')}
        </div>
      `;

      document.getElementById('ai-mode-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiMode = ev.target.value;
        __eqDeps.STATE.aiSelectedStratId = null;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-strat-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiSelectedStratId = ev.target.value;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-lev-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiLeverage = Number(ev.target.value) || 10;
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-stop-sel')?.addEventListener('change', (ev) => {
        const v = ev.target.value;
        if (v.startsWith('FIXED_')) { __eqDeps.STATE.aiStopMode = 'FIXED_PCT'; __eqDeps.STATE.aiStopFixedPct = Number(v.split('_')[1]) || 5; }
        else { __eqDeps.STATE.aiStopMode = v; }
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('ai-be-sel')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.aiBeTriggerPct = Number(ev.target.value);
        (0, __eqDeps.runAiAnalysis)(false);
      });
      document.getElementById('btn-ai-refine-dna')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        if (!eng?.refineStrategyDna || !__eqDeps.STATE.aiOptResult) return;
        const activeCfg = {
          leverage: __eqDeps.STATE.aiLeverage,
          stopMode: __eqDeps.STATE.aiStopMode,
          stopFixedPct: __eqDeps.STATE.aiStopFixedPct,
          beTriggerPct: __eqDeps.STATE.aiBeTriggerPct
        };
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult.best;
        const res = eng.refineStrategyDna(currentStrat, __eqDeps.STATE.aiOptResult.features, __eqDeps.STATE.symbol, activeCfg);
        if (!res.ok || !res.refined) {
          (0, __eqDeps.showToast)(res.reason || 'Estratégia atual já está otimizada!', 'info');
          return;
        }
        __eqDeps.STATE.aiRefinementReport = res.report;
        eng.saveStrategyToVault?.(res.refined, { symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, stats: res.refined.stats });
        __eqDeps.STATE.aiStrategies.unshift(res.refined);
        __eqDeps.STATE.aiSelectedStratId = res.refined.id;
        __eqDeps.STATE.aiSignals = res.refined.signals;
        __eqDeps.STATE.aiStats = res.refined.stats;
        __eqDeps.STATE.aiCurrent = eng.evaluateLiveStatus(res.refined, __eqDeps.STATE.aiOptResult.features, {
          symbol: __eqDeps.STATE.symbol, tf: __eqDeps.STATE.tf, mode: __eqDeps.STATE.aiMode, walls: __eqDeps.STATE.walls, eqhEql: __eqDeps.STATE.eqhEql, config: activeCfg
        });
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.renderAiPriceLines)();
        (0, __eqDeps.renderAiSidebar)();
        (0, __eqDeps.showToast)(`🧬 DNA Refinado: Win ${res.report.afterWinRate}% (${(0, __eqDeps.fmtSigned)(res.report.afterNet, 1, '%')})!`, 'ok');
      });
      document.getElementById('btn-ai-pin-master')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult?.best;
        if (!eng?.setGlobalPanelStrategy || !currentStrat) return;
        eng.setGlobalPanelStrategy(currentStrat, {
          symbol: __eqDeps.STATE.symbol,
          tf: __eqDeps.STATE.tf,
          stats: currentStrat.stats,
          customName: `⭐ ${__eqDeps.STATE.symbol.replace('USDT', '')} (${__eqDeps.STATE.tf}) · ${currentStrat.strategy.stopLabel}`
        });
        (0, __eqDeps.showToast)('🌐 Estratégia replicada como Mestre em todo o Painel!', 'ok');
      });
      document.getElementById('btn-ai-copy-sync')?.addEventListener('click', () => {
        copyChartSyncDiagnostics();
      });
      document.getElementById('btn-ai-copy-evid')?.addEventListener('click', () => {
        copyChartSyncDiagnostics();
      });
      document.getElementById('btn-ai-send-order')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        if (!eng?.calculateDeterministicOrder || !plan) return;
        const ord = eng.calculateDeterministicOrder(plan, __eqDeps.STATE.symbol, __eqDeps.STATE.tf);
        if (ord?.text) (0, __eqDeps.copyTextSafe)(ord.text, `🚀 Ordem ${__eqDeps.STATE.symbol} (Q=${ord.qtyFmt}) enviada ao Paper Bot!`);
      });
      document.getElementById('btn-ai-export-csv')?.addEventListener('click', () => {
        const eng = window.EncryptosBacktestEngine;
        const currentStrat = __eqDeps.STATE.aiStrategies.find((s) => s.id === __eqDeps.STATE.aiSelectedStratId) || __eqDeps.STATE.aiOptResult?.best;
        if (!eng?.exportSignalsCsv || !currentStrat) return;
        const csv = eng.exportSignalsCsv(__eqDeps.STATE.symbol, __eqDeps.STATE.tf, currentStrat);
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `signals_${__eqDeps.STATE.symbol}_${__eqDeps.STATE.tf}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1200);
      });
    }

    return { renderAiSidebar, copyChartSyncDiagnostics, paperCycleEvidence };
  };
})(window);
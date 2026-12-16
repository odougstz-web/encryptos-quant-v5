/**
 * ENCRYPTOS BLACKBOX & VETO COPY BRIDGE — js/ui/blackbox-copy-bridge.js (v1.0.0)
 * Módulo independente (Zero Build / IIFE / 100% Safari iOS / Stealth Carbono).
 * Unifica bot_decision_log + desk_live_radar + aba "Por Que Não Entrou?" + estado do Bot/ML
 * para copiar e auditar a sincronia entre motores em 1 toque.
 */
(function (root) {
  'use strict';

  if (root.EncryptosBlackboxCopyBridge && root.EncryptosBlackboxCopyBridge.VERSION === '1.0.0') {
    return;
  }

  const VERSION = '1.0.0';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  const MASTER_STRAT_KEY = 'eq_active_panel_strategy_v1';

  const STATE = {
    busy: false,
    observer: null,
    injectTimer: 0,
    lastFullJson: '',
    lastCompactJson: '',
    lastReportMeta: null
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS & FIREBASE REST)
   * ========================================================================= */
  function safeJsonParse(raw, fb = null) {
    try {
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function safeLsGet(key, fb = null) {
    try {
      return safeJsonParse(root.localStorage?.getItem(key), fb);
    } catch (_) {
      return fb;
    }
  }

  function safeNum(v, dec = 2) {
    const n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(dec)) : null;
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function getCloudCfg() {
    const saved = safeLsGet(CLOUD_CFG_KEY, null);
    let url = String(saved?.dbUrl || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
    url = url.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (!/^https?:\/\//i.test(url)) url = DEFAULT_CLOUD_URL;
    return {
      dbUrl: url,
      authSecret: String(saved?.authSecret || '').trim()
    };
  }

  async function fetchFbNode(cfg, nodePath, timeoutMs = 4800) {
    if (!cfg?.dbUrl || typeof fetch !== 'function') return null;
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

  function showToast(msg, tone = 'info') {
    if (typeof root.__EQ_CHART_BRIDGE__?.toast === 'function') {
      try {
        root.__EQ_CHART_BRIDGE__.toast(msg, tone);
        return;
      } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    let wrap = document.getElementById('eq-bb-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'eq-bb-toast-wrap';
      wrap.setAttribute('data-eq-bb-own', '1');
      wrap.style.cssText = [
        'position:fixed',
        'top:max(0.75rem, env(safe-area-inset-top))',
        'right:0.75rem',
        'left:0.75rem',
        'max-width:24rem',
        'margin-left:auto',
        'z-index:99999',
        'display:flex',
        'flex-direction:column',
        'gap:6px',
        'pointer-events:none',
        'font-family:"JetBrains Mono",monospace'
      ].join(';');
      document.body.appendChild(wrap);
    }
    const colors = {
      ok: 'background:#0c0c0e;border:1px solid rgba(0,255,136,0.55);color:#00ff88;',
      err: 'background:#0c0c0e;border:1px solid rgba(255,30,66,0.55);color:#ff1e42;',
      warn: 'background:#0c0c0e;border:1px solid rgba(249,115,22,0.55);color:#f97316;',
      info: 'background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;'
    };
    const item = document.createElement('div');
    item.setAttribute('data-eq-bb-own', '1');
    item.style.cssText = `${colors[tone] || colors.info}padding:9px 12px;border-radius:12px;font-size:11px;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,0.75);backdrop-filter:blur(8px);`;
    item.textContent = String(msg || '');
    wrap.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 220ms ease';
      setTimeout(() => item.remove(), 240);
    }, 3200);
  }

  /* =========================================================================
   * 2. NORMALIZAÇÃO DE LOGS DA CAIXA-PRETA, RADAR & ABA "POR QUE NÃO ENTROU?"
   * ========================================================================= */
  function normalizeLogArray(raw) {
    if (!raw) return [];
    let arr = [];
    if (Array.isArray(raw)) arr = raw;
    else if (Array.isArray(raw.entries)) arr = raw.entries;
    else if (Array.isArray(raw.items)) arr = raw.items;
    else if (Array.isArray(raw.logs)) arr = raw.logs;
    else if (typeof raw === 'object') arr = Object.values(raw);
    return arr.filter((x) => x && typeof x === 'object');
  }

  function extractTimeMs(entry) {
    const raw = entry?.ts ?? entry?.timestamp ?? entry?.timeMs ?? entry?.updatedAt ?? entry?.timeSec ?? entry?.time ?? 0;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n < 1e12 ? n * 1000 : n;
  }

  function normalizeDecisionEntry(raw, fallbackSource = 'bot_decision_log') {
    const sym = String(raw.symbol || raw.sym || raw.s || raw.coin || '').toUpperCase();
    const tsMs = extractTimeMs(raw);
    const veto = raw.vetoReason || raw.veto || raw.blockedBy || raw.rejectReason || raw.reason || null;
    const status = String(raw.status || raw.decision || raw.action || (veto ? 'VETOED' : 'AUDITED')).toUpperCase();
    const agents = Array.isArray(raw.agents12)
      ? raw.agents12.filter((a) => a && a.vote && a.vote !== 'OK').map((a) => `${a.id || a.name}:${a.vote}(${a.detail || ''})`)
      : null;

    return {
      source: fallbackSource,
      symbol: sym || null,
      tf: raw.tf || raw.timeframe || null,
      side: raw.side || raw.direction || null,
      subBotId: raw.subBotId || raw.bot || null,
      phase: raw.phase || null,
      status,
      vetoReason: veto ? String(veto) : null,
      score: safeNum(raw.score ?? raw.finalScore ?? raw.rankScore, 1),
      mlProb: safeNum(raw.mlProb ?? raw.ml, 1),
      oosNetPct: safeNum(raw.oosNetPct ?? raw.stats?.oosNetPct, 1),
      distEma29Pct: safeNum(raw.distEma29Pct, 2),
      distBaseAtr: safeNum(raw.distBaseAtr ?? raw.effDistBaseAtr, 2),
      corridorRR: safeNum(raw.corridorRR, 2),
      oiTrend: safeNum(raw.oiTrend ?? raw.oiEff, 2),
      tpsRatio: safeNum(raw.tpsRatio, 2),
      takerRatio: safeNum(raw.takerRatio ?? raw.effTaker, 2),
      price: safeNum(raw.price ?? raw.entry, 6),
      rank: safeNum(raw.rank ?? raw.queuePos, 0),
      timeIso: tsMs ? new Date(tsMs).toISOString() : null,
      tsMs: tsMs || null,
      failedAgents: agents && agents.length ? agents : null
    };
  }

  function isElementVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const style = root.getComputedStyle ? root.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function extractWhyNotFromDom() {
    if (typeof document === 'undefined') return { activeModal: null, capturedCards: [] };

    const modalTitle = (document.getElementById('modal-sym-title')?.innerText || '').trim();
    const modalSub = (document.getElementById('modal-sym-sub')?.innerText || '').trim();
    const modalSnap = (document.getElementById('modal-scanner-snap')?.innerText || '').trim();

    const activeModal = (modalTitle || modalSnap) ? {
      title: modalTitle || null,
      subtitle: modalSub || null,
      scannerSnap: modalSnap || null
    } : null;

    const capturedCards = [];
    const seenTexts = new Set();

    const pushSnippet = (containerLabel, rawText) => {
      const clean = String(rawText || '')
        .replace(/\r/g, '')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (clean.length < 24) return;
      const sig = clean.slice(0, 140);
      if (seenTexts.has(sig)) return;
      seenTexts.add(sig);

      const symMatch = clean.match(/\b([A-Z0-9]{2,14}USDT)\b/);
      const alerts = clean
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /alerta|veto|bloq|motivo|recus|não entrou|nao entrou|abaixo|negativ|curto|sem entrada|pavio|cooldown|esticad|oos|ml\s*\d+/i.test(l))
        .slice(0, 12);

      capturedCards.push({
        container: containerLabel,
        symbol: symMatch ? symMatch[1] : null,
        extractedReasons: alerts,
        rawExcerpt: clean.slice(0, 680)
      });
    };

    // 1. Lista principal do modal de auditoria (backtest.html / Lab IA)
    const tradesList = document.getElementById('modal-trades-list');
    if (tradesList && isElementVisible(tradesList)) {
      const children = Array.from(tradesList.children).slice(0, 40);
      if (children.length) {
        children.forEach((ch) => pushSnippet('modal-trades-list', ch.innerText));
      } else {
        pushSnippet('modal-trades-list', tradesList.innerText);
      }
    }

    // 2. Qualquer aba/modal/container visível relacionado a "Por Que Não Entrou" ou "Caixa-Preta"
    const knownSelectors = [
      '[data-tab-panel*="blackbox" i]',
      '[data-tab-panel*="whynot" i]',
      '[id*="blackbox" i]',
      '[id*="caixa-preta" i]',
      '[id*="why-not" i]',
      '[id*="nao-entrou" i]',
      '[id*="missed" i]'
    ];
    knownSelectors.forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (el.getAttribute('data-eq-bb-own') || !isElementVisible(el)) return;
          const items = Array.from(el.children).filter((c) => isElementVisible(c) && (c.innerText || '').trim().length > 24);
          if (items.length >= 2 && items.length <= 50) {
            items.slice(0, 35).forEach((it) => pushSnippet(sel, it.innerText));
          } else {
            pushSnippet(sel, el.innerText);
          }
        });
      } catch (_) {}
    });

    // 3. Fallback inteligente: procura o card/modal visível que contenha o botão "Por Que Não Entrou"
    if (capturedCards.length === 0) {
      const allBtns = Array.from(document.querySelectorAll('button, [role="tab"]'));
      const whyBtn = allBtns.find((b) =>
        !b.getAttribute('data-eq-bb-own') &&
        isElementVisible(b) &&
        /por\s+que\s+n[aã]o\s+entrou|caixa[\s-]*preta/i.test(b.innerText || '')
      );
      if (whyBtn) {
        const panelRoot = whyBtn.closest('[role="dialog"], section, main, .fixed, .modal') || whyBtn.parentElement?.parentElement;
        if (panelRoot) {
          const cards = Array.from(panelRoot.querySelectorAll('article, li, [class*="rounded-"]'))
            .filter((el) => {
              if (el.getAttribute('data-eq-bb-own') || !isElementVisible(el)) return false;
              const txt = (el.innerText || '').trim();
              return txt.length >= 45 && txt.length <= 1600 && /\b[A-Z0-9]{2,14}USDT\b/.test(txt);
            })
            .slice(0, 30);
          cards.forEach((c) => pushSnippet('visible-why-not-panel', c.innerText));
        }
      }
    }

    return { activeModal, capturedCards: capturedCards.slice(0, 40) };
  }

  function extractWhyNotFromMemory() {
    const out = [];
    const sources = [
      { key: '__EQ_LAST_MISSED_SIGNALS__', val: root.__EQ_LAST_MISSED_SIGNALS__ },
      { key: '__EQ_BLACKBOX_LOG__', val: root.__EQ_BLACKBOX_LOG__ },
      { key: '__EQ_WHY_NOT_ENTRIES__', val: root.__EQ_WHY_NOT_ENTRIES__ }
    ];
    for (const s of sources) {
      if (Array.isArray(s.val) && s.val.length) {
        s.val.slice(-40).forEach((it) => {
          if (it && typeof it === 'object') out.push(normalizeDecisionEntry(it, s.key));
        });
      }
    }
    return out;
  }

  function categorizeVetoKey(reasonText) {
    const r = String(reasonText || '').trim();
    if (!r) return 'sem_motivo_registrado';
    const low = r.toLowerCase();
    if (low.includes('ml_veto') || /ml\s*\d+%/.test(low)) return 'ml_veto';
    if (low.includes('esticad') || low.includes('ema29') || low.includes('base_')) return 'veto_esticada_base_atr';
    if (low.includes('corredor') || low.includes('corridor') || low.includes('parede')) return 'corredor_liquidez_curto';
    if (low.includes('pavio')) return 'pavio_rejeicao';
    if (low.includes('oi(') || low.includes('open interest') || low.includes('short covering')) return 'oi_insuficiente_ou_ausente';
    if (low.includes('taker') || low.includes('cvd')) return 'taker_ou_cvd_fraco';
    if (low.includes('tps') || low.includes('hft')) return 'tps_hft_abaixo_gatilho';
    if (low.includes('fraca_vs_btc') || low.includes('contra o btc') || low.includes('exp_btc')) return 'forca_vs_btc_negativa_ou_zero';
    if (low.includes('oos(')) return 'oos_ou_poucos_trades';
    if (low.includes('ltb')) return 'sem_rompimento_ltb';
    if (low.includes('fase_')) return 'fase_f1_f6_abaixo_minimo';
    if (low.includes('aguardando_gatilho')) return 'aguardando_gatilho_raiz';
    if (low.includes('cooldown')) return 'cooldown_ativo';
    if (low.includes('mediana20')) return 'contra_mediana20';
    if (low.includes('btc_reset') || low.includes('bot_')) return 'btc_reset_ou_subbot_off';
    if (low.includes('meio da caixa')) return 'meio_da_caixa';
    return r.slice(0, 48);
  }

  function summarizeVetos(decisionLogs, radarQueue, domCards) {
    const map = new Map();

    const addHit = (reasonRaw, sym, src) => {
      if (!reasonRaw) return;
      const bucket = categorizeVetoKey(reasonRaw);
      const cur = map.get(bucket) || { category: bucket, count: 0, symbols: new Set(), examples: [] };
      cur.count++;
      if (sym) cur.symbols.add(sym);
      if (cur.examples.length < 4 && !cur.examples.includes(reasonRaw)) {
        cur.examples.push(String(reasonRaw).slice(0, 120));
      }
      if (!cur.sources) cur.sources = new Set();
      cur.sources.add(src);
      map.set(bucket, cur);
    };

    decisionLogs.forEach((d) => {
      if (d.vetoReason) addHit(d.vetoReason, d.symbol, d.source);
    });
    radarQueue.forEach((q) => {
      if (q.vetoReason) addHit(q.vetoReason, q.symbol, 'desk_live_radar');
    });
    domCards.forEach((c) => {
      (c.extractedReasons || []).forEach((r) => addHit(r, c.symbol, 'ui_why_not'));
    });

    return Array.from(map.values())
      .map((x) => ({
        category: x.category,
        count: x.count,
        symbols: Array.from(x.symbols).slice(0, 15),
        sources: Array.from(x.sources || []),
        examples: x.examples
      }))
      .sort((a, b) => b.count - a.count);
  }

  /* =========================================================================
   * 3. COLETA COMPLETA & DIAGNÓSTICO DE SINCRONIA ENTRE MOTORES
   * ========================================================================= */
  async function collectBlackboxBundle() {
    const cfg = getCloudCfg();
    const [
      decisionLogRaw,
      radarRaw,
      tgStateRaw,
      tgConfigRaw,
      mlBrainRaw,
      top3Raw
    ] = await Promise.all([
      fetchFbNode(cfg, 'bot_decision_log'),
      fetchFbNode(cfg, 'desk_live_radar'),
      fetchFbNode(cfg, 'telegram_cloud_state'),
      fetchFbNode(cfg, 'telegram_cloud_config'),
      fetchFbNode(cfg, 'ml_brain_live'),
      fetchFbNode(cfg, 'ml_top3_tracker')
    ]);

    const cutoff24h = Date.now() - (24 * 60 * 60 * 1000);
    const allDecisionLogs = normalizeLogArray(decisionLogRaw)
      .map((x) => normalizeDecisionEntry(x, 'bot_decision_log'))
      .sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0));

    const logs24h = allDecisionLogs.filter((x) => !x.tsMs || x.tsMs >= cutoff24h);
    const nonEntries24h = logs24h.filter((x) => x.vetoReason || !/^(OPEN|ENTRY|SIGNAL|EXECUTED|TRIGGERED)$/i.test(x.status));

    const radarQueue = (Array.isArray(radarRaw?.scannedQueue) ? radarRaw.scannedQueue : [])
      .map((q, idx) => normalizeDecisionEntry({ ...q, queuePos: idx + 1 }, 'desk_live_radar'));

    const domCapture = extractWhyNotFromDom();
    const memCapture = extractWhyNotFromMemory();

    const nowSec = Math.floor(Date.now() / 1000);
    const watchingMap = (tgStateRaw?.watching && typeof tgStateRaw.watching === 'object') ? tgStateRaw.watching : {};
    const watchingSummary = Object.values(watchingMap).map((w) => ({
      symbol: w.symbol,
      side: w.side,
      subBotId: w.subBotId || null,
      tf: w.tf || null,
      entry: safeNum(w.entry, 6),
      stop: safeNum(w.stop, 6),
      lastRoePct: safeNum(w.lastRoePct, 1),
      mfePct: safeNum(w.mfePct, 2),
      maePct: safeNum(w.maePct, 2),
      beLocked: Boolean(w.beLocked),
      setupTag: w.setupTag || null
    }));

    const activeCooldowns = Object.entries(tgStateRaw?.cooldownBySym || {})
      .map(([sym, sec]) => ({
        symbol: sym,
        sinceMinAgo: Math.max(0, Math.round((nowSec - Number(sec || 0)) / 60))
      }))
      .filter((x) => x.sinceMinAgo <= 180)
      .sort((a, b) => a.sinceMinAgo - b.sinceMinAgo);

    const chartState = typeof root.__EQ_CHART_BRIDGE__?.getState === 'function'
      ? root.__EQ_CHART_BRIDGE__.getState()
      : null;

    const localEngineVer = String(root.EncryptosBacktestEngine?.VERSION || 'N/A');
    const cloudEngineVer = radarRaw?.engineInfo?.version ? String(radarRaw.engineInfo.version) : null;
    const localPaper = safeLsGet(RISK_STORE_KEY, null);
    const localMaster = safeLsGet(MASTER_STRAT_KEY, null);
    const vetoSummary = summarizeVetos(nonEntries24h.concat(memCapture), radarQueue, domCapture.capturedCards);

    const syncDiagnostics = [];
    if (!decisionLogRaw || allDecisionLogs.length === 0) {
      syncDiagnostics.push('Nó /encryptos_v5/bot_decision_log está vazio no Firebase (o worker da nuvem ainda não está gravando histórico 24h de vetos; usando desk_live_radar + tela atual).');
    }
    if (!radarRaw) {
      syncDiagnostics.push('Nó /encryptos_v5/desk_live_radar não respondeu ou está vazio (verifique se o workflow do Bot Telegram está rodando).');
    } else if (radarRaw.paused || radarRaw.botActive === false) {
      syncDiagnostics.push('Bot Nuvem Telegram está PAUSADO (paused=true / botActive=false).');
    }
    if (cloudEngineVer && localEngineVer !== 'N/A' && cloudEngineVer !== localEngineVer) {
      syncDiagnostics.push(`Versão de Engine divergente: Navegador v${localEngineVer} vs Bot Nuvem v${cloudEngineVer}.`);
    }
    if (chartState?.tf && radarRaw?.activeConfig?.engineTf && String(chartState.tf).toLowerCase() !== String(radarRaw.activeConfig.engineTf).toLowerCase()) {
      syncDiagnostics.push(`TF divergente: Gráfico aberto em ${String(chartState.tf).toUpperCase()} vs Bot Nuvem em ${String(radarRaw.activeConfig.engineTf).toUpperCase()}.`);
    }
    if (radarQueue.length > 0 && radarQueue.every((q) => Boolean(q.vetoReason))) {
      syncDiagnostics.push(`100% da fila ativa atual (${radarQueue.length} moedas) foi vetada no último ciclo do Bot Nuvem.`);
    }
    if (activeCooldowns.length > 0) {
      syncDiagnostics.push(`${activeCooldowns.length} moeda(s) tiveram sinal recente nos últimos 180 min (verificar trava de cooldown).`);
    }

    const fullPayload = {
      schema: 'encryptos.blackbox.sync_export.v1',
      exportedAt: new Date().toISOString(),
      pageUrl: typeof location !== 'undefined' ? (location.pathname + location.search) : '',
      enginesSync: {
        browserEngineVersion: localEngineVer,
        cloudBotVersion: radarRaw?.version || tgStateRaw?.version || null,
        cloudEngineInfo: radarRaw?.engineInfo || null,
        cloudBotActive: radarRaw?.botActive ?? tgStateRaw?.botActive ?? null,
        cloudRadarUpdatedIso: radarRaw?.ts ? new Date(Number(radarRaw.ts)).toISOString() : null,
        cloudActiveConfig: radarRaw?.activeConfig || tgConfigRaw || null,
        btcRegime: radarRaw?.btcRegime || tgStateRaw?.btcRegime || null,
        localMasterStrategy: localMaster?.name || localMaster?.ruleId || null,
        localPaperOpenCount: Array.isArray(localPaper?.openPositions) ? localPaper.openPositions.length : null,
        mlBrainLive: mlBrainRaw ? {
          version: mlBrainRaw.version || null,
          trainedIso: mlBrainRaw.trainedIso || null,
          totalSamplesInDb: safeNum(mlBrainRaw.totalSamplesInDb, 0),
          mlOosWinRatePct: safeNum(mlBrainRaw.winModel?.mlOosWinRatePct, 1),
          oosLiftPct: safeNum(mlBrainRaw.winModel?.oosLiftPct, 1)
        } : null,
        top3BucketsSummary: top3Raw?.bucketsSummary || null
      },
      syncDiagnostics,
      vetoSummary,
      cloudRadarQueueNow: radarQueue,
      blackbox24hNonEntries: nonEntries24h.slice(0, 120),
      whyNotPanelCapture: {
        activeModal: domCapture.activeModal,
        memoryRecords: memCapture.slice(0, 40),
        visibleCards: domCapture.capturedCards
      },
      chartBridgeContext: chartState ? {
        symbol: chartState.symbol,
        tf: chartState.tf,
        aiDirectTrigger: Boolean(chartState.aiCurrent?.directTrigger),
        aiScoreLong: safeNum(chartState.aiCurrent?.scoreLong, 1),
        aiReasons: Array.isArray(chartState.aiCurrent?.reasons) ? chartState.aiCurrent.reasons.slice(0, 12) : []
      } : null,
      cloudBotOpenAndCooldowns: {
        watchingCount: watchingSummary.length,
        watching: watchingSummary,
        recentCooldowns: activeCooldowns
      }
    };

    const compactPayload = {
      schema: 'encryptos.blackbox.compact.v1',
      exportedAt: fullPayload.exportedAt,
      enginesSync: fullPayload.enginesSync,
      syncDiagnostics,
      vetoSummary,
      cloudRadarQueueNow: radarQueue.map((q) => ({
        s: q.symbol, tf: q.tf, side: q.side, bot: q.subBotId, ph: q.phase,
        sc: q.score, ml: q.mlProb, oos: q.oosNetPct,
        baseAtr: q.distBaseAtr, ema29: q.distEma29Pct, corr: q.corridorRR,
        oi: q.oiTrend, tpsR: q.tpsRatio, taker: q.takerRatio,
        st: q.status, veto: q.vetoReason, fail: q.failedAgents
      })),
      blackbox24hNonEntries: nonEntries24h.slice(0, 50).map((d) => ({
        t: d.timeIso, s: d.symbol, tf: d.tf, side: d.side, bot: d.subBotId,
        sc: d.score, ml: d.mlProb, veto: d.vetoReason, st: d.status
      })),
      whyNotPanelCapture: {
        activeModal: domCapture.activeModal,
        cardsCount: domCapture.capturedCards.length,
        cards: domCapture.capturedCards.slice(0, 20).map((c) => ({
          s: c.symbol,
          reasons: c.extractedReasons.length ? c.extractedReasons : [c.rawExcerpt.slice(0, 220)]
        }))
      },
      watchingCount: watchingSummary.length,
      watchingSymbols: watchingSummary.map((w) => `${w.symbol}(${w.side} ${w.lastRoePct ?? 0}%)`),
      recentCooldowns: activeCooldowns.slice(0, 15)
    };

    const meta = {
      logs24hCount: nonEntries24h.length,
      radarCount: radarQueue.length,
      domCardsCount: domCapture.capturedCards.length + memCapture.length,
      vetoCatsCount: vetoSummary.length,
      alertsCount: syncDiagnostics.length,
      topVeto: vetoSummary[0] ? `${vetoSummary[0].category} (${vetoSummary[0].count}x)` : 'Nenhum veto capturado'
    };

    return { fullPayload, compactPayload, meta };
  }

  /* =========================================================================
   * 4. CÓPIA 1-TOQUE & MODAL STEALTH CARBONO (SAFARI iOS SAFE)
   * ========================================================================= */
  async function tryDirectCopy(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.setAttribute('data-eq-bb-own', '1');
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  function downloadJsonFile(text, fileName) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function openBlackboxCopyModal(compactText, fullText, meta) {
    if (typeof document === 'undefined' || !document.body) return;
    let modal = document.getElementById('eq-bb-copy-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-bb-copy-modal';
      modal.setAttribute('data-eq-bb-own', '1');
      modal.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:99990',
        'background:rgba(0,0,0,0.86)', 'backdrop-filter:blur(8px)',
        'display:flex', 'align-items:flex-end', 'justify-content:center',
        'padding:10px', 'font-family:"JetBrains Mono",monospace'
      ].join(';');
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal) modal.style.display = 'none';
      });
      document.body.appendChild(modal);
    }

    const kbCompact = (compactText.length / 1024).toFixed(1);
    const kbFull = (fullText.length / 1024).toFixed(1);
    let activeMode = 'compact';

    modal.innerHTML = `
      <div data-eq-bb-own="1" style="width:100%;max-width:44rem;max-height:90dvh;overflow-y:auto;background:#0c0c0e;border:1px solid #32323b;border-radius:20px;padding:14px;color:#f4f4f5;box-shadow:0 24px 60px rgba(0,0,0,0.9);padding-bottom:max(14px,env(safe-area-inset-bottom));">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid #232329;padding-bottom:10px;margin-bottom:10px;">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:800;color:#ffffff;">📦 Caixa-Preta &amp; Não-Entradas (Sincronia)</div>
            <div style="font-size:10px;color:#8a8a95;margin-top:2px;">Principal trava: <strong style="color:#f97316;">${escapeHtml(meta.topVeto)}</strong></div>
          </div>
          <button id="eq-bb-modal-close" type="button" style="width:32px;height:32px;border-radius:10px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-weight:800;cursor:pointer;">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px;text-align:center;font-variant-numeric:tabular-nums;">
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:7px 4px;">
            <div style="font-size:9px;color:#8a8a95;">LOG 24H</div>
            <div style="font-size:14px;font-weight:800;color:${meta.logs24hCount > 0 ? '#00ff88' : '#9ca3af'};">${meta.logs24hCount}</div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:7px 4px;">
            <div style="font-size:9px;color:#8a8a95;">FILA RADAR</div>
            <div style="font-size:14px;font-weight:800;color:#22c55e;">${meta.radarCount}</div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:7px 4px;">
            <div style="font-size:9px;color:#8a8a95;">NÃO ENTROU</div>
            <div style="font-size:14px;font-weight:800;color:#f97316;">${meta.domCardsCount}</div>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:7px 4px;">
            <div style="font-size:9px;color:#8a8a95;">ALERTAS</div>
            <div style="font-size:14px;font-weight:800;color:${meta.alertsCount > 0 ? '#ff1e42' : '#00ff88'};">${meta.alertsCount}</div>
          </div>
        </div>

        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <button id="eq-bb-tab-compact" type="button" style="flex:1;padding:7px 8px;border-radius:10px;background:#ffffff;color:#050506;border:1px solid #ffffff;font-size:10.5px;font-weight:800;cursor:pointer;">⚡ Resumo p/ Chat (${kbCompact} KB)</button>
          <button id="eq-bb-tab-full" type="button" style="flex:1;padding:7px 8px;border-radius:10px;background:#141418;color:#a1a1aa;border:1px solid #232329;font-size:10.5px;font-weight:700;cursor:pointer;">🗄️ Completo (${kbFull} KB)</button>
        </div>

        <textarea id="eq-bb-modal-ta" readonly rows="10"
          style="width:100%;box-sizing:border-box;background:#050506;border:1px solid #232329;border-radius:12px;padding:10px;color:#e4e4e7;font-family:'JetBrains Mono',monospace;font-size:16px;line-height:1.4;outline:none;resize:vertical;"></textarea>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button id="eq-bb-modal-dl" type="button" style="padding:10px 12px;border-radius:12px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-size:11px;font-weight:700;cursor:pointer;">⬇️ Baixar .JSON</button>
          <button id="eq-bb-modal-copy" type="button" style="flex:1;padding:10px 14px;border-radius:12px;background:#00ff88;border:none;color:#050506;font-size:12px;font-weight:800;cursor:pointer;">📋 Copiar Tudo Agora (1 Toque)</button>
        </div>
      </div>
    `;

    modal.style.display = 'flex';
    const ta = document.getElementById('eq-bb-modal-ta');
    const tabCompact = document.getElementById('eq-bb-tab-compact');
    const tabFull = document.getElementById('eq-bb-tab-full');

    const syncTabUi = () => {
      const txt = activeMode === 'compact' ? compactText : fullText;
      if (ta) ta.value = txt;
      if (tabCompact && tabFull) {
        const isC = activeMode === 'compact';
        tabCompact.style.background = isC ? '#ffffff' : '#141418';
        tabCompact.style.color = isC ? '#050506' : '#a1a1aa';
        tabCompact.style.borderColor = isC ? '#ffffff' : '#232329';
        tabFull.style.background = !isC ? '#ffffff' : '#141418';
        tabFull.style.color = !isC ? '#050506' : '#a1a1aa';
        tabFull.style.borderColor = !isC ? '#ffffff' : '#232329';
      }
    };
    syncTabUi();

    document.getElementById('eq-bb-modal-close')?.addEventListener('click', () => {
      modal.style.display = 'none';
    });
    tabCompact?.addEventListener('click', () => { activeMode = 'compact'; syncTabUi(); });
    tabFull?.addEventListener('click', () => { activeMode = 'full'; syncTabUi(); });

    document.getElementById('eq-bb-modal-dl')?.addEventListener('click', () => {
      const txt = activeMode === 'compact' ? compactText : fullText;
      downloadJsonFile(txt, `encryptos_blackbox_${activeMode}_${Date.now()}.json`);
      showToast('⬇️ Arquivo .JSON da Caixa-Preta baixado!', 'ok');
    });

    document.getElementById('eq-bb-modal-copy')?.addEventListener('click', () => {
      const txt = activeMode === 'compact' ? compactText : fullText;
      let syncedOk = false;
      try {
        if (ta) {
          ta.focus();
          ta.select();
          ta.setSelectionRange(0, ta.value.length);
          syncedOk = document.execCommand('copy');
        }
      } catch (_) {}

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(txt).then(() => {
          showToast('✅ Caixa-Preta & Não-Entradas copiadas! Cole no chat.', 'ok');
          modal.style.display = 'none';
        }).catch(() => {
          if (syncedOk) {
            showToast('✅ Caixa-Preta & Não-Entradas copiadas! Cole no chat.', 'ok');
            modal.style.display = 'none';
          } else {
            showToast('Toque na caixa de texto acima e escolha Copiar.', 'warn');
          }
        });
      } else if (syncedOk) {
        showToast('✅ Caixa-Preta & Não-Entradas copiadas! Cole no chat.', 'ok');
        modal.style.display = 'none';
      } else {
        showToast('Toque na caixa de texto acima e escolha Copiar.', 'warn');
      }
    });
  }

  async function copyAll(opts = {}) {
    if (STATE.busy) return null;
    STATE.busy = true;
    showToast('⏳ Reunindo Caixa-Preta 24h, Radar e Não-Entradas...', 'info');
    try {
      const { fullPayload, compactPayload, meta } = await collectBlackboxBundle();
      const compactText = JSON.stringify(compactPayload, null, 2);
      const fullText = JSON.stringify(fullPayload, null, 2);
      STATE.lastCompactJson = compactText;
      STATE.lastFullJson = fullText;
      STATE.lastReportMeta = meta;

      const preferFull = Boolean(opts.full);
      const targetText = preferFull ? fullText : compactText;

      if (!opts.forceModal) {
        const copied = await tryDirectCopy(targetText);
        if (copied) {
          showToast(
            `📋 Copiado! Log:${meta.logs24hCount} · Radar:${meta.radarCount} · Tela:${meta.domCardsCount} (Top: ${meta.topVeto})`,
            'ok'
          );
          return { ok: true, copiedDirectly: true, meta, compactPayload, fullPayload };
        }
      }

      openBlackboxCopyModal(compactText, fullText, meta);
      return { ok: true, copiedDirectly: false, meta, compactPayload, fullPayload };
    } catch (err) {
      showToast(`❌ Falha ao coletar Caixa-Preta: ${err?.message || 'erro'}`, 'err');
      return { ok: false, error: err?.message || String(err) };
    } finally {
      STATE.busy = false;
    }
  }

  /* =========================================================================
   * 5. INJEÇÃO AUTOMÁTICA DO BOTÃO NA CAIXA-PRETA E NA ABA "POR QUE NÃO ENTROU?"
   * ========================================================================= */
  function createActionButton(id, label, compact = false) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (id) btn.id = id;
    btn.setAttribute('data-eq-bb-own', '1');
    btn.title = 'Copiar todos os sinais que não entraram + motivos de veto (bot_decision_log, desk_live_radar e tela atual)';
    btn.textContent = label;
    btn.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'gap:5px',
      compact ? 'padding:5px 10px' : 'padding:7px 12px',
      'border-radius:10px',
      'background:#141418',
      'border:1px solid rgba(0,255,136,0.45)',
      'color:#00ff88',
      'font-family:"JetBrains Mono",monospace',
      compact ? 'font-size:10.5px' : 'font-size:11px',
      'font-weight:800',
      'cursor:pointer',
      'white-space:nowrap',
      'flex-shrink:0'
    ].join(';');
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      copyAll({ forceModal: ev.shiftKey });
    });
    return btn;
  }

  function injectContextualButtons() {
    if (typeof document === 'undefined' || !document.body) return;

    // 1. Injeta botão ao lado de qualquer aba/botão "Por Que Não Entrou" ou "Caixa-Preta"
    const candidates = Array.from(document.querySelectorAll('button, [role="tab"], a, h2, h3'));
    let mountedContextual = false;

    for (const el of candidates) {
      if (el.getAttribute('data-eq-bb-own') || el.getAttribute('data-eq-bb-wired')) continue;
      const txt = (el.innerText || el.textContent || '').trim();
      if (!txt || txt.length > 64) continue;
      const isWhyNot = /por\s+que\s+n[aã]o\s+entrou/i.test(txt);
      const isBlackbox = /caixa[\s-]*preta/i.test(txt);
      if (!isWhyNot && !isBlackbox) continue;

      const parent = el.parentElement;
      if (!parent || parent.querySelector('[data-eq-bb-own="1"][data-eq-bb-inline="1"]')) {
        el.setAttribute('data-eq-bb-wired', '1');
        mountedContextual = true;
        continue;
      }

      const btn = createActionButton('', isWhyNot ? '📋 Copiar Não-Entradas' : '📋 Copiar Caixa-Preta', true);
      btn.setAttribute('data-eq-bb-inline', '1');
      el.insertAdjacentElement('afterend', btn);
      el.setAttribute('data-eq-bb-wired', '1');
      mountedContextual = true;
    }

    // 2. Injeta também na barra de ações do modal de auditoria do backtest.html (#btn-modal-refine-dna)
    const dnaBtn = document.getElementById('btn-modal-refine-dna');
    if (dnaBtn && dnaBtn.parentElement && !document.getElementById('eq-bb-modal-btn')) {
      const mBtn = createActionButton('eq-bb-modal-btn', '📋 Copiar Vetos', true);
      dnaBtn.parentElement.appendChild(mBtn);
      mountedContextual = true;
    }

    // 3. Fallback discreto no cabeçalho se a página ainda não mostrou nenhuma aba de Caixa-Preta/Por Que Não Entrou
    if (!mountedContextual && !document.getElementById('eq-bb-hdr-btn')) {
      const cloudBtn = document.getElementById('btn-cloud-sync');
      if (cloudBtn && cloudBtn.parentElement) {
        const hBtn = createActionButton('eq-bb-hdr-btn', '📋 Caixa-Preta', true);
        cloudBtn.insertAdjacentElement('afterend', hBtn);
      }
    }
  }

  function scheduleInject() {
    if (STATE.injectTimer) clearTimeout(STATE.injectTimer);
    STATE.injectTimer = setTimeout(injectContextualButtons, 220);
  }

  function boot() {
    injectContextualButtons();
    if (typeof MutationObserver !== 'undefined' && document.body && !STATE.observer) {
      STATE.observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.target && m.target.getAttribute && m.target.getAttribute('data-eq-bb-own')) continue;
          if (m.addedNodes && m.addedNodes.length > 0) {
            scheduleInject();
            break;
          }
        }
      });
      STATE.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  root.EncryptosBlackboxCopyBridge = {
    VERSION,
    collectBlackboxBundle,
    copyAll,
    openModal: () => copyAll({ forceModal: true }),
    getLastExport: () => ({
      meta: STATE.lastReportMeta,
      compactJson: STATE.lastCompactJson,
      fullJson: STATE.lastFullJson
    })
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
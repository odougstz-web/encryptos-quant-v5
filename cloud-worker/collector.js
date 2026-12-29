/**
 * ENCRYPTOS CLOUD COLLECTOR v5.2.0 — cloud-worker/collector.js
 * Coleta Top 35 Nata Hidratada (F1 ENCRYPTOS Copy bn2 por Trades/m 1m) + Pass-Through Neutro + Limpeza 2h
 * Node.js 20 + Playwright | Compatível com Plano Gratuito Firebase RTDB + Top 3 Auto-ML Curado
 *
 * O que mudou na v5.2.0:
 *  1. DESTRAVAMENTO DO LIMITE EXATO DE 35 MOEDAS: Remove o piso antigo Math.max(50, ...) que ignorava
 *     coin_limit='35' do workflow, permitindo coletar qualquer recorte enxuto >= 10 (padrão 35 moedas
 *     100% hidratadas e sem campos null, pesando ~15KB no Firebase, com suporte intacto a 'ALL').
 *  2. SINCRONIA COM PASS-THROUGH NEUTRO (session-tracker.js v5.2.0): Ajusta LEGACY_COINS_CAP ao recorte
 *     escolhido (35 moedas puras na ordem nativa de Trades/m 1m do eAssets, garantindo BTCUSDT incluso).
 *  3. BLINDAGEM DE MEMÓRIA CHROMIUM 24/7: Flags leves anti-vazamento de RAM em container Linux Ubuntu 24.04
 *     + guarda require.main === module para segurança total no Smoke Check 15s.
 */

'use strict';

const { chromium } = require('playwright');
const {createCollectorRecovery}=require('./collector-recovery');
const {createSnapshotWriter}=require('./panel-snapshot-ipc');
const COLLECTOR_VERSION='5.2.1';
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('./firebase-write-ack');

/* =========================================================================
 * 1. CONFIGURAÇÕES DO ROBÔ NA NUVEM (TOP 35 F1 COPY + PASS-THROUGH + 2H)
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');

const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const EASSETS_EMAIL = String(process.env.EASSETS_EMAIL || '').trim();
const EASSETS_PASSWORD = String(process.env.EASSETS_PASSWORD || '').trim();
const EASSETS_COOKIES_JSON = String(process.env.EASSETS_COOKIES_JSON || '').trim();

const INITIAL_HYDRATION_SEC = Math.max(40, Number(process.env.INITIAL_HYDRATION_SEC || 120));
const PANEL_LOOP_MS = Math.max(2000, Number(process.env.PANEL_LOOP_SEC || 2) * 1000);
const REMOTE_QUEUE_POLL_MS = 2000;
const LOOP_SCHEDULER_TICK_MS = 100;
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').trim().toLowerCase();
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));

// Política fixa: somente Top 35 moedas mais negociadas do F1 ENCRYPTOS Copy bn2.
const RAW_COIN_LIMIT = '35'; // Operator policy: the only universe is eAssets F1 Copy Top 35.
const PARSED_COIN_LIMIT = Number(RAW_COIN_LIMIT);
const WANT_ALL_COINS = RAW_COIN_LIMIT === 'ALL' || (Number.isFinite(PARSED_COIN_LIMIT) && PARSED_COIN_LIMIT >= 500);
const TARGET_COIN_LIMIT = WANT_ALL_COINS
  ? Math.max(550, Number.isFinite(PARSED_COIN_LIMIT) && PARSED_COIN_LIMIT > 0 ? PARSED_COIN_LIMIT : 600)
  : Math.max(10, Number.isFinite(PARSED_COIN_LIMIT) && PARSED_COIN_LIMIT > 0 ? Math.round(PARSED_COIN_LIMIT) : 35);
const LEGACY_COINS_CAP = WANT_ALL_COINS ? 64 : Math.max(10, Math.min(64, TARGET_COIN_LIMIT));

const MAX_RUN_MINUTES = Math.max(10, Number(process.env.MAX_RUN_MINUTES || 236));
const CLEANUP_INTERVAL_MIN = Math.max(30, Number(process.env.CLEANUP_INTERVAL_MIN || 120));
const CLEANUP_INTERVAL_MS = CLEANUP_INTERVAL_MIN * 60 * 1000;
const TOP3_LIMIT = 3;
const MAX_ACTIVE_TRACKERS = 9;
const SYMBOL_COOLDOWN_SEC = 3600;
const MAX_COMPACT_ML_HISTORY = 300;
const TIMELINE_WAIT_MS = 15000;

const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
const EASSETS_LOGIN_URL = 'https://eassets.ai/en/login';

const SKIP_META_KEYS = new Set([
  'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols',
  'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount', 'matrix'
]);

const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

// Schema posicional ultra-compacto (42 colunas por moeda)
const MATRIX_COLS = Object.freeze([
  'p', 'c1d', 'oi5', 'oiTr5', 'oiTr4h', 'lsr5', 'lsrTr5', 'lsrTr4h',
  'tps1', 'tps5', 'tps30', 'tpsR', 'tl1', 'tl5',
  'e1', 'e5', 'e15', 'e1h', 'e4h',
  'eb1', 'eb5', 'eb15', 'eb1h', 'eb4h',
  'rsi1', 'rsi5', 'rsi15', 'rng5', 'rng15', 'rng1h', 'rng4h', 'em5', 'em1h',
  'stg', 'stgSc', 'sc4p', 'hEb', 'pkEb', 'hOi', 'hRng', 'hHft', 'cool'
]);

/* =========================================================================
 * 2. UTILITÁRIOS PUROS & CLIENTE REST FIREBASE
 * ========================================================================= */
function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [${tag}] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normSym(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.toUpperCase().trim()
    .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
    .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!s || ['USDT', 'USDC', 'PANEL', 'TIMELINE', 'LIVE'].includes(s)) return '';
  if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|BUSD|FDUSD|USD)$/.test(s)) s += 'USDT';
  return /^[A-Z0-9]{4,22}$/.test(s) ? s : '';
}

function numScalar(v, fb = null) {
  if (Array.isArray(v)) {
    if (!v.length) return fb;
    const last = v[v.length - 1];
    const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fb;
  }
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fb;
}

function r2(v) {
  return Number.isFinite(v) ? Number(v.toFixed(2)) : 0;
}

function clamp1(v) {
  if (!Number.isFinite(v)) return 0;
  return v < -1 ? -1 : v > 1 ? 1 : Number(v.toFixed(3));
}

async function fbRequest(path, method = 'GET', bodyObj = null, required=false, responseMode) {
  if (!FIREBASE_DB_URL.startsWith('https://')) {if(required)throw Error('Firebase unavailable');return null;}
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQ}`;
  try {
    const opts = {
      method,
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000)
    };
    if (bodyObj !== null && method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(bodyObj);
    }
    const res = await fetch(firebaseRequestUrl(url,method,responseMode), opts);
    if (!res.ok) {
      log('FB-WARN', `HTTP ${res.status} em ${cleanPath}`);
      if(required)throw Error('Firebase HTTP '+res.status);return null;
    }
    return await firebaseSuccessBody(res,responseMode);
  } catch (err) {
    log('FB-ERR', `${cleanPath}: ${err.message}`);
    if(required)throw err;return null;
  }
}

/* =========================================================================
 * 3. CONEXÃO DOS MÓDULOS DO CLOUD-WORKER
 * ========================================================================= */
const { createAuthSession } = require('./auth-session');
const { createPanelExporter } = require('./panel-exporter');
const { createSessionTracker } = require('./session-tracker');
const { createMlTracker } = require('./ml-tracker');
const { createTimelineCollector } = require('./timeline-collector');
const {createTimelineNativeArchive,writeLocalContext}=require('./timeline-native-archive');
const timelineArchive=createTimelineNativeArchive({fbRequest,secret:process.env.TIMELINE_ARCHIVE_KEY||FIREBASE_SECRET,log,
  writeContext:obj=>writeLocalContext('/tmp/eassets_macro_observations.json',obj)});

const { loginAndHydratePanelOnce } = createAuthSession({
  EASSETS_EMAIL, EASSETS_PASSWORD, EASSETS_COOKIES_JSON,
  EASSETS_PANEL_URL, EASSETS_LOGIN_URL, INITIAL_HYDRATION_SEC, sleep, log
});

const { attachEassetsCaptureHooks, attachPageDiagnostics, triggerPanelJsonModalAndCapture } = createPanelExporter({
  EASSETS_PANEL_URL, EASSETS_JSON_FORMAT, EASSETS_CANDLES_LIMIT, WANT_ALL_COINS, TARGET_COIN_LIMIT, sleep, log
});

const { loadInitialMlTrackerState, updateTop3TrackerAndMl } = createMlTracker({
  fbRequest, log, r2, MAX_COMPACT_ML_HISTORY, TOP3_LIMIT, MAX_ACTIVE_TRACKERS, SYMBOL_COOLDOWN_SEC
});

const { loadInitialSessionsState, saveSessionsState, decaySessionsOnCleanup, processAllCoinsSessionsAndPublish } = createSessionTracker({
  fbRequest, log, r2, normSym, numScalar, clamp1, SKIP_META_KEYS, MATRIX_COLS, LEGACY_COINS_CAP, updateTop3TrackerAndMl, timelineArchive, publishLocalSnapshot:createSnapshotWriter()
});

const { harvestCoinTimelineInDedicatedTab } = createTimelineCollector({
  normSym, EASSETS_PANEL_URL, sleep, TIMELINE_WAIT_MS, DT_REGEX, fbRequest, log
});

async function wakeUpPanelGrid(easPage) {
  await easPage.bringToFront().catch(() => {});
  await easPage.evaluate(() => {
    Array.from(document.querySelectorAll('button')).forEach((b) => {
      if (/^(accept|accept all|got it|i understand|dismiss|continue to panel)$/i.test((b.innerText || '').trim())) {
        try { b.click(); } catch (_) {}
      }
    });
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('resize'));
  }).catch(() => {});
  await easPage.mouse.move(640, 380).catch(() => {});
  await easPage.mouse.wheel(0, 260).catch(() => {});
  await sleep(220);
  await easPage.mouse.wheel(0, -260).catch(() => {});
}

async function performTwoHourCleanup(tlPageRef, tlBusy, sessionsState, mlState, lastEvalPack) {
  log('CLEANUP-2H', '🧹 Salvando telemetria & Top 3, sem recarregar o painel ativo...');
  if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, true);
  decaySessionsOnCleanup(sessionsState);
  await saveSessionsState(sessionsState, true);
  if (!tlBusy && tlPageRef.page && !tlPageRef.page.isClosed()) {
    await tlPageRef.page.close().catch(() => {});
    tlPageRef.page = null;
  }
}

async function recoverPanelOnce(easPage, netStats) {
  log('PANEL-RECOVERY', 'Sem lote novo por 120s: uma recarga normal, seguida de hidratação completa.');
  netStats.latestNetworkJson = '';
  await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(INITIAL_HYDRATION_SEC * 1000);
  if (easPage.url().toLowerCase().includes('/panel')) await wakeUpPanelGrid(easPage);
}

/* =========================================================================
 * 4. LOOP PRINCIPAL 24/7 NA NUVEM (v5.2.0 TOP 35 F1 COPY PASS-THROUGH)
 * ========================================================================= */
async function main() {
  const scopeLabel = WANT_ALL_COINS ? `ALL (${TARGET_COIN_LIMIT})` : `Top ${TARGET_COIN_LIMIT} F1 Copy`;
  log('BOOT', `Iniciando Collector v${COLLECTOR_VERSION} (${scopeLabel} | Formato ${EASSETS_JSON_FORMAT} | Cap ${LEGACY_COINS_CAP}) | Turno ${MAX_RUN_MINUTES}m | Loop ${PANEL_LOOP_MS / 1000}s`);
  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;

  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-blink-features=AutomationControlled',
    '--js-flags=--max-old-space-size=1536',
    '--window-size=1920,1080'
  ];

  const browser = await chromium.launch({ headless: true, args });
  const rawVer = (browser.version() || '131.0.0.0').replace(/^HeadlessChrome\//i, '');

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    permissions: ['clipboard-read', 'clipboard-write'],
    userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${rawVer} Safari/537.36`,
    locale: 'en-US'
  });
  await attachEassetsCaptureHooks(context);

  const netStats = { wsOpened: 0, wsFrames: 0, latestNetworkJson: '', lastAuthErr: '' };
  let easPage = await context.newPage();
  attachPageDiagnostics(easPage, netStats);
  const tlPageRef = { page: null };

  try {
    const [sessionsState, mlState] = await Promise.all([loadInitialSessionsState(), loadInitialMlTrackerState()]);
    await fbRequest('collector_heartbeat', 'PUT', {
      status: 'HYDRATING_PANEL',
      version: COLLECTOR_VERSION,
      coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
      startedAt: Date.now()
    }, false, ACK_ONLY);
    await loginAndHydratePanelOnce(context, easPage, netStats);

    let lastTick = 0, lastQueuePoll = 0, queuePollBusy = false, lastCleanup = Date.now(), lastEvalPack = null, cycle = 0, lastQueueId = '', tlBusy = false;

    const recovery = createCollectorRecovery({graceMs: INITIAL_HYDRATION_SEC * 1000});
    while (Date.now() < deadlineMs) {
      const now = Date.now();
      if (now - lastCleanup >= CLEANUP_INTERVAL_MS) {
        lastCleanup = now;
        await performTwoHourCleanup(tlPageRef, tlBusy, sessionsState, mlState, lastEvalPack);
      }
      if (recovery.shouldReload(now) && !easPage.isClosed() && easPage.url().toLowerCase().includes('/panel')) {
        recovery.markReload();
        try { await recoverPanelOnce(easPage, netStats); }
        catch (e) { log('PANEL-RECOVERY-WARN', 'Recarga falhou; aguardando sem repetir.'); }
      }

      if (now - lastTick >= PANEL_LOOP_MS) {
        lastTick = now;
        cycle++;
        try {
          if (easPage.isClosed()) {
            easPage = await context.newPage();
            attachPageDiagnostics(easPage, netStats);
            await loginAndHydratePanelOnce(context, easPage, netStats);
          }

          const panelReady = easPage.url().toLowerCase().includes('/panel');
          const cap = panelReady ? await triggerPanelJsonModalAndCapture(easPage, netStats) : {raw:'',via:'PANEL_NOT_READY'};
          const resPack = await processAllCoinsSessionsAndPublish(cap.raw, cap.via, sessionsState, mlState);
          recovery.observe(Boolean(resPack), Date.now());
          if (resPack) lastEvalPack = resPack;

          await fbRequest('collector_heartbeat', 'PUT', {
            status: resPack ? 'ONLINE_PASSTHROUGH' : 'WAITING_DATA',
            version: COLLECTOR_VERSION,
            cycle,
            coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
            totalCoins: resPack?.totalMatrixCoins || 0,
            recovery: {...recovery.status(Date.now()), reason: resPack ? null : panelReady ? 'NO_VALID_EXPORT' : 'PANEL_NOT_READY'},
            nativeTop5: (resPack?.stagesSummary?.nativeTopOrder || []).slice(0, 5),
            stages: resPack?.stagesSummary?.counts || null,
            sessionTicks: sessionsState.ticks,
            timelineNative:timelineArchive.health(),
            top3Root: (mlState.top3Now || []).map((x) => `#${x.rk} ${x.s}(Sc:${x.sc})`),
            ts: Date.now()
          }, false, ACK_ONLY);
        } catch (e) {
          recovery.observe(false, Date.now());
          log('LOOP-ERR', `Ciclo #${cycle}: ${e.message}`);
        }
      }

      // Poll da fila em background para não atrasar o ciclo de coleta do painel.
      if (!tlBusy && !queuePollBusy && now - lastQueuePoll >= REMOTE_QUEUE_POLL_MS) {
        lastQueuePoll = now;
        queuePollBusy = true;
        fbRequest('remote_queue', 'GET')
          .then((q) => {
            if (!q?.symbol || q.status !== 'PENDING' || q.id === lastQueueId || Date.now() - Number(q.ts || 0) >= 120000) {
              return null;
            }
            lastQueueId = q.id;
            tlBusy = true;
            return fbRequest('remote_queue', 'PATCH', { status: 'PROCESSING', startedAt: Date.now() })
              .then(() => harvestCoinTimelineInDedicatedTab(context, tlPageRef, q.symbol))
              .then(() => fbRequest('remote_queue', 'PATCH', { status: 'DONE', completedAt: Date.now() }))
              .catch(() => {})
              .finally(() => { tlBusy = false; });
          })
          .catch(() => {})
          .finally(() => { queuePollBusy = false; });
      }

      // Checa o agendamento frequentemente, mas espera somente o restante do intervalo-alvo.
      // Se uma extração levar mais de 2s, o próximo ciclo começa assim que o atual terminar.
      const elapsedSinceTick = Date.now() - lastTick;
      const untilNextPanelCycle = Math.max(25, PANEL_LOOP_MS - elapsedSinceTick);
      await sleep(Math.min(LOOP_SCHEDULER_TICK_MS, untilNextPanelCycle));
    }

    await saveSessionsState(sessionsState, true);
    if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, false);
    log('DONE', `Turno v${COLLECTOR_VERSION} finalizado (${cycle} ciclos | Limite ${scopeLabel}).`);
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[FATAL]', err.message || err);
    process.exit(1);
  });
}

module.exports = {
  VERSION: COLLECTOR_VERSION,
  WANT_ALL_COINS,
  TARGET_COIN_LIMIT,
  LEGACY_COINS_CAP,
  MATRIX_COLS,
  normSym,
  numScalar,
  main
};
/**
 * ENCRYPTOS CLOUD COLLECTOR v5.0.1 — cloud-worker/collector.js
 * Coleta 500+ Moedas (ALL) em https://eassets.ai/panel + Memória Sessions + 4 Estágios + Matriz Compacta
 * Node.js 20 + Playwright | Compatível com Plano Gratuito Firebase RTDB + Top 3 Auto-ML na Raiz
 */

'use strict';

const { chromium } = require('playwright');

/* =========================================================================
 * 1. CONFIGURAÇÕES DO ROBÔ NA NUVEM (500+ MOEDAS + SESSIONS + LIMPEZA 2H)
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');

const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const EASSETS_EMAIL = String(process.env.EASSETS_EMAIL || '').trim();
const EASSETS_PASSWORD = String(process.env.EASSETS_PASSWORD || '').trim();
const EASSETS_COOKIES_JSON = String(process.env.EASSETS_COOKIES_JSON || '').trim();

const INITIAL_HYDRATION_SEC = Math.max(40, Number(process.env.INITIAL_HYDRATION_SEC || 120));
const PANEL_LOOP_MS = Math.max(15000, Number(process.env.PANEL_LOOP_SEC || 20) * 1000);
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').trim().toLowerCase();
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));
// 'ALL' (ou >= 500) coleta todas as 520+ moedas da corretora em modo Rows (compacted)
const RAW_COIN_LIMIT = String(process.env.EASSETS_COIN_LIMIT || 'ALL').trim().toUpperCase();
const WANT_ALL_COINS = RAW_COIN_LIMIT === 'ALL' || Number(RAW_COIN_LIMIT) >= 500 || Number(RAW_COIN_LIMIT) <= 0;
const TARGET_COIN_LIMIT = WANT_ALL_COINS ? Math.max(550, Number(RAW_COIN_LIMIT) || 600) : Math.max(50, Number(RAW_COIN_LIMIT) || 500);
const LEGACY_COINS_CAP = 64; // Dicionário curado multi-estágios p/ retrocompatibilidade imediata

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

// Schema posicional ultra-compacto (36 colunas por moeda -> 530 moedas em ~55KB!)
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

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQ}`;
  try {
    const opts = { method, headers: { Accept: 'application/json' } };
    if (bodyObj !== null && method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(bodyObj);
    }
    const res = await fetch(url, opts);
    if (!res.ok) {
      log('FB-WARN', `HTTP ${res.status} em ${cleanPath}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    log('FB-ERR', `${cleanPath}: ${err.message}`);
    return null;
  }
}

// Contratos das peças do coletor; a autenticação usa o fluxo v4.9 escolhido.
const { createAuthSession } = require('./auth-session');
const { createPanelExporter } = require('./panel-exporter');
const { createSessionTracker } = require('./session-tracker');
const { createMlTracker } = require('./ml-tracker');
const { createTimelineCollector } = require('./timeline-collector');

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
  fbRequest, log, r2, normSym, numScalar, clamp1, SKIP_META_KEYS, MATRIX_COLS, LEGACY_COINS_CAP, updateTop3TrackerAndMl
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
  await easPage.mouse.wheel(0, 280).catch(() => {});
  await sleep(220);
  await easPage.mouse.wheel(0, -280).catch(() => {});
}

async function performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack) {
  log('CLEANUP-2H', '🧹 Limpando RAM do Chromium + salvando Sessions & Top 3...');
  if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, true);
  decaySessionsOnCleanup(sessionsState);
  await saveSessionsState(sessionsState, true);
  await Promise.all([fbRequest('coins', 'DELETE'), fbRequest('collector_debug', 'DELETE')]).catch(() => {});
  if (!tlBusy && tlPageRef.page && !tlPageRef.page.isClosed()) { await tlPageRef.page.close().catch(() => {}); tlPageRef.page = null; }
  netStats.latestNetworkJson = '';
  if (easPage && !easPage.isClosed()) {
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(16000);
    await wakeUpPanelGrid(easPage);
  }
}

/* =========================================================================
 * 8. LOOP PRINCIPAL 24/7 NA NUVEM (v5.0.1 RADAR 500+ & SESSIONS)
 * ========================================================================= */
async function main() {
  log('BOOT', `Iniciando Collector v5.0.1 (500+ Moedas ALL + Sessions + 4 Estágios) | Turno ${MAX_RUN_MINUTES}m | Loop ${PANEL_LOOP_MS / 1000}s`);
  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  const args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled', '--window-size=1920,1080'];
  const browser = await chromium.launch({ headless: true, args });
  const rawVer = browser.version() || '131.0.0.0';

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
    await fbRequest('collector_heartbeat', 'PUT', { status: 'HYDRATING_500', version: '5.0', startedAt: Date.now() });
    await loginAndHydratePanelOnce(context, easPage, netStats);

    let lastTick = 0, lastCleanup = Date.now(), lastEvalPack = null, emptyStreak = 0, cycle = 0, lastQueueId = '', tlBusy = false;

    while (Date.now() < deadlineMs) {
      const now = Date.now();
      if (now - lastCleanup >= CLEANUP_INTERVAL_MS || emptyStreak >= 5) {
        lastCleanup = now; emptyStreak = 0;
        await performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack);
      }

      if (now - lastTick >= PANEL_LOOP_MS) {
        lastTick = now; cycle++;
        try {
          if (easPage.isClosed()) {
            easPage = await context.newPage();
            attachPageDiagnostics(easPage, netStats);
            await loginAndHydratePanelOnce(context, easPage, netStats);
          }
          const cap = await triggerPanelJsonModalAndCapture(easPage, netStats);
          const resPack = await processAllCoinsSessionsAndPublish(cap.raw, cap.via, sessionsState, mlState);
          if (resPack) { emptyStreak = 0; lastEvalPack = resPack; } else emptyStreak++;

          await fbRequest('collector_heartbeat', 'PUT', {
            status: resPack ? 'ONLINE_500_SESSIONS' : 'WAITING_DATA',
            version: '5.0',
            cycle,
            totalCoins: resPack?.totalMatrixCoins || 0,
            stages: resPack?.stagesSummary?.counts || null,
            sessionTicks: sessionsState.ticks,
            top3Root: (mlState.top3Now || []).map((x) => `#${x.rk} ${x.s}(Stg${x.stg}:${x.rkSc})`),
            ts: Date.now()
          });
        } catch (e) {
          log('LOOP-ERR', `Ciclo #${cycle}: ${e.message}`);
        }
      }

      if (!tlBusy) {
        const q = await fbRequest('remote_queue', 'GET');
        if (q?.symbol && q.status === 'PENDING' && q.id !== lastQueueId && Date.now() - Number(q.ts || 0) < 120000) {
          lastQueueId = q.id; tlBusy = true;
          fbRequest('remote_queue', 'PATCH', { status: 'PROCESSING', startedAt: Date.now() })
            .then(() => harvestCoinTimelineInDedicatedTab(context, tlPageRef, q.symbol))
            .then(() => fbRequest('remote_queue', 'PATCH', { status: 'DONE', completedAt: Date.now() }))
            .catch(() => {})
            .finally(() => { tlBusy = false; });
        }
      }
      await sleep(2000);
    }

    await saveSessionsState(sessionsState, true);
    if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, false);
    log('DONE', `Turno v5.0 finalizado (${cycle} ciclos | ${Object.keys(sessionsState.bySym).length} moedas no Sessions).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[FATAL]', err.message || err);
  process.exit(1);
});
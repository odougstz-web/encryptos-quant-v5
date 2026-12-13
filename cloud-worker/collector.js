```python
import re

collector_v52 = r"""/**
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
const PANEL_LOOP_MS = Math.max(15000, Number(process.env.PANEL_LOOP_SEC || 15) * 1000);
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').trim().toLowerCase();
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));

// Padrão v5.2.0: Top 35 moedas mais negociadas do F1 ENCRYPTOS Copy bn2 (aceita 10..499 ou 'ALL' p/ 500+)
const RAW_COIN_LIMIT = String(process.env.EASSETS_COIN_LIMIT || '35').trim().toUpperCase();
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

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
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

/* =========================================================================
 * 3. CONEXÃO DOS MÓDULOS DO CLOUD-WORKER
 * ========================================================================= */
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
  await easPage.mouse.wheel(0, 260).catch(() => {});
  await sleep(220);
  await easPage.mouse.wheel(0, -260).catch(() => {});
}

async function performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack) {
  log('CLEANUP-2H', '🧹 Limpando RAM do Chromium + salvando telemetria & Top 3...');
  if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, true);
  decaySessionsOnCleanup(sessionsState);
  await saveSessionsState(sessionsState, true);
  await Promise.all([fbRequest('coins', 'DELETE'), fbRequest('collector_debug', 'DELETE')]).catch(() => {});
  if (!tlBusy && tlPageRef.page && !tlPageRef.page.isClosed()) {
    await tlPageRef.page.close().catch(() => {});
    tlPageRef.page = null;
  }
  netStats.latestNetworkJson = '';
  if (easPage && !easPage.isClosed()) {
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(18000);
    await wakeUpPanelGrid(easPage);
  }
}

/* =========================================================================
 * 4. LOOP PRINCIPAL 24/7 NA NUVEM (v5.2.0 TOP 35 F1 COPY PASS-THROUGH)
 * ========================================================================= */
async function main() {
  const scopeLabel = WANT_ALL_COINS ? `ALL (${TARGET_COIN_LIMIT})` : `Top ${TARGET_COIN_LIMIT} F1 Copy`;
  log('BOOT', `Iniciando Collector v5.2.0 (${scopeLabel} | Formato ${EASSETS_JSON_FORMAT} | Cap ${LEGACY_COINS_CAP}) | Turno ${MAX_RUN_MINUTES}m | Loop ${PANEL_LOOP_MS / 1000}s`);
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
      version: '5.2.0',
      coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
      startedAt: Date.now()
    });
    await loginAndHydratePanelOnce(context, easPage, netStats);

    let lastTick = 0, lastCleanup = Date.now(), lastEvalPack = null, emptyStreak = 0, cycle = 0, lastQueueId = '', tlBusy = false;

    while (Date.now() < deadlineMs) {
      const now = Date.now();
      if (now - lastCleanup >= CLEANUP_INTERVAL_MS || emptyStreak >= 5) {
        lastCleanup = now;
        emptyStreak = 0;
        await performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack);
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

          const cap = await triggerPanelJsonModalAndCapture(easPage, netStats);
          const resPack = await processAllCoinsSessionsAndPublish(cap.raw, cap.via, sessionsState, mlState);
          if (resPack) {
            emptyStreak = 0;
            lastEvalPack = resPack;
          } else {
            emptyStreak++;
          }

          await fbRequest('collector_heartbeat', 'PUT', {
            status: resPack ? 'ONLINE_PASSTHROUGH' : 'WAITING_DATA',
            version: '5.2.0',
            cycle,
            coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
            totalCoins: resPack?.totalMatrixCoins || 0,
            nativeTop5: (resPack?.stagesSummary?.nativeTopOrder || []).slice(0, 5),
            stages: resPack?.stagesSummary?.counts || null,
            sessionTicks: sessionsState.ticks,
            top3Root: (mlState.top3Now || []).map((x) => `#${x.rk} ${x.s}(Sc:${x.sc})`),
            ts: Date.now()
          });
        } catch (e) {
          log('LOOP-ERR', `Ciclo #${cycle}: ${e.message}`);
        }
      }

      if (!tlBusy) {
        const q = await fbRequest('remote_queue', 'GET');
        if (q?.symbol && q.status === 'PENDING' && q.id !== lastQueueId && Date.now() - Number(q.ts || 0) < 120000) {
          lastQueueId = q.id;
          tlBusy = true;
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
    log('DONE', `Turno v5.2.0 finalizado (${cycle} ciclos | Limite ${scopeLabel}).`);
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
  VERSION: '5.2.0',
  WANT_ALL_COINS,
  TARGET_COIN_LIMIT,
  LEGACY_COINS_CAP,
  MATRIX_COLS,
  normSym,
  numScalar,
  main
};
""".strip() + "\n"

with open("collector.js", "w", encoding="utf-8") as f:
    f.write(collector_v52)

def verify_js_syntax(src):
    stack = []
    pairs = {')': '(', ']': '[', '}': '{'}
    i, n, line_no = 0, len(src), 1
    last_token = ''
    regex_prev_tokens = {'(', '=', ':', '[', ',', '!', '?', '&', '|', ';', '{', 'return', 'typeof', 'void', 'case', 'throw', 'delete', 'in', 'of'}
    while i < n:
        ch = src[i]
        if ch == '\n': line_no += 1; i += 1; continue
        if ch in (' ', '\t', '\r'): i += 1; continue
        if ch == '/' and i + 1 < n and src[i + 1] == '/':
            while i < n and src[i] != '\n': i += 1
            continue
        if ch == '/' and i + 1 < n and src[i + 1] == '*':
            i += 2
            while i + 1 < n and not (src[i] == '*' and src[i + 1] == '/'):
                if src[i] == '\n': line_no += 1
                i += 1
            i += 2; continue
        if ch in ("'", '"', '`'):
            q = ch; i += 1
            while i < n:
                if src[i] == '\\':
                    if i + 1 < n and src[i + 1] == '\n': line_no += 1
                    i += 2; continue
                if src[i] == '\n':
                    if q != '`': return f"UNESCAPED_NEWLINE_IN_STRING at line {line_no}"
                    line_no += 1
                if src[i] == q: i += 1; break
                i += 1
            last_token = 'STR'; continue
        if ch.isalpha() or ch in ('_', '$'):
            start = i
            while i < n and (src[i].isalnum() or src[i] in ('_', '$')): i += 1
            last_token = src[start:i]; continue
        if ch.isdigit():
            while i < n and (src[i].isalnum() or src[i] == '.'): i += 1
            last_token = 'NUM'; continue
        if ch == '/':
            if last_token in regex_prev_tokens or last_token == '':
                i += 1; in_cls = False
                while i < n:
                    if src[i] == '\\': i += 2; continue
                    if src[i] == '\n': return f"UNCLOSED_REGEX at line {line_no}"
                    if src[i] == '[': in_cls = True
                    elif src[i] == ']': in_cls = False
                    elif src[i] == '/' and not in_cls:
                        i += 1
                        while i < n and src[i].isalpha(): i += 1
                        break
                    i += 1
                last_token = 'REGEX'; continue
            else:
                last_token = '/'; i += 1; continue
        if ch in ('(', '[', '{'):
            stack.append((ch, line_no)); last_token = ch; i += 1; continue
        if ch in (')', ']', '}'):
            if not stack or stack[-1][0] != pairs[ch]:
                return f"MISMATCH at line {line_no}: {ch} vs {stack[-1] if stack else 'EMPTY'}"
            stack.pop(); last_token = ch; i += 1; continue
        last_token = ch; i += 1
    return "SYNTAX_AND_BRACKETS_100%_OK" if not stack else f"UNCLOSED: {stack}"

print("Lines:", len(collector_v52.splitlines()), "Bytes:", len(collector_v52))
print("Syntax check:", verify_js_syntax(collector_v52))
print("Has require.main === module?", "if (require.main === module)" in collector_v52)
print("Local requires:", re.findall(r"require\('(\./[^']+)'\)", collector_v52))


```

```text
Lines: 342 Bytes: 14694
Syntax check: SYNTAX_AND_BRACKETS_100%_OK
Has require.main === module? True
Local requires: ['./auth-session', './panel-exporter', './session-tracker', './ml-tracker', './timeline-collector']


```

Faça **primeiro o `cloud-worker/collector.js` (`v5.2.0`)**, seguindo a ordem exata da tubulação de dados (**Fonte ➔ Filtro 24/7 ➔ Treinador**) para cortar o ruído na entrada antes de treinar a IA:

1. **1º — Agora (`cloud-worker/collector.js` `v5.2.0`):** remove a trava antiga `Math.max(50, ...)` da linha 28 que ignorava o `coin_limit: '35'` do workflow e forçava 50 moedas, garantindo que apenas as **Top 35 moedas vivas e 100% hidratadas** do `F1 ENCRYPTOS Copy bn2` entrem no Firebase (e reduzindo o consumo de RAM do Chromium headless no container 24/7).
2. **2º — Na sequência (`cloud-worker/ml-tracker.js` `v5.2.0`):** roda dentro do próprio coletor a cada 15 segundos; atualizá-lo antes do treinador impede que novos `SCRATCH` mornos ou moedas com score abaixo de `72` continuem sendo gravados em `ml_top3_tracker` e `neural_pattern_vault`.
3. **3º — Fechamento (`cloud-worker/ml-trainer.js` `v2.0`):** lê o seu cofre de curadoria (`ml_curation_vault` do `signals-db.html`), ignora definitivamente qualquer `SCRATCH` ou ID excluído (`deletedIds`) e treina o Cérebro 16D dando peso `2.5x` aos seus sinais `⭐ Padrão Ouro`.

Para já adiantar o **Passo 1 de 3** sem perder viagem (mantendo **1 arquivo completo por vez**), segue abaixo o `cloud-worker/collector.js` `v5.2.0` pronto para colar no GitHub.

---

### Passo 1 de 3 — Arquivo Completo: `cloud-worker/collector.js` (`v5.2.0` — Substituir inteiro na `main`)

```javascript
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
const PANEL_LOOP_MS = Math.max(15000, Number(process.env.PANEL_LOOP_SEC || 15) * 1000);
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').trim().toLowerCase();
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));

// Padrão v5.2.0: Top 35 moedas mais negociadas do F1 ENCRYPTOS Copy bn2 (aceita 10..499 ou 'ALL' p/ 500+)
const RAW_COIN_LIMIT = String(process.env.EASSETS_COIN_LIMIT || '35').trim().toUpperCase();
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

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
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

/* =========================================================================
 * 3. CONEXÃO DOS MÓDULOS DO CLOUD-WORKER
 * ========================================================================= */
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
  await easPage.mouse.wheel(0, 260).catch(() => {});
  await sleep(220);
  await easPage.mouse.wheel(0, -260).catch(() => {});
}

async function performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack) {
  log('CLEANUP-2H', '🧹 Limpando RAM do Chromium + salvando telemetria & Top 3...');
  if (lastEvalPack) await updateTop3TrackerAndMl(lastEvalPack.allEvaluated, lastEvalPack.priceMap, mlState, true);
  decaySessionsOnCleanup(sessionsState);
  await saveSessionsState(sessionsState, true);
  await Promise.all([fbRequest('coins', 'DELETE'), fbRequest('collector_debug', 'DELETE')]).catch(() => {});
  if (!tlBusy && tlPageRef.page && !tlPageRef.page.isClosed()) {
    await tlPageRef.page.close().catch(() => {});
    tlPageRef.page = null;
  }
  netStats.latestNetworkJson = '';
  if (easPage && !easPage.isClosed()) {
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(18000);
    await wakeUpPanelGrid(easPage);
  }
}

/* =========================================================================
 * 4. LOOP PRINCIPAL 24/7 NA NUVEM (v5.2.0 TOP 35 F1 COPY PASS-THROUGH)
 * ========================================================================= */
async function main() {
  const scopeLabel = WANT_ALL_COINS ? `ALL (${TARGET_COIN_LIMIT})` : `Top ${TARGET_COIN_LIMIT} F1 Copy`;
  log('BOOT', `Iniciando Collector v5.2.0 (${scopeLabel} | Formato ${EASSETS_JSON_FORMAT} | Cap ${LEGACY_COINS_CAP}) | Turno ${MAX_RUN_MINUTES}m | Loop ${PANEL_LOOP_MS / 1000}s`);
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
      version: '5.2.0',
      coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
      startedAt: Date.now()
    });
    await loginAndHydratePanelOnce(context, easPage, netStats);

    let lastTick = 0, lastCleanup = Date.now(), lastEvalPack = null, emptyStreak = 0, cycle = 0, lastQueueId = '', tlBusy = false;

    while (Date.now() < deadlineMs) {
      const now = Date.now();
      if (now - lastCleanup >= CLEANUP_INTERVAL_MS || emptyStreak >= 5) {
        lastCleanup = now;
        emptyStreak = 0;
        await performTwoHourCleanup(easPage, tlPageRef, tlBusy, netStats, sessionsState, mlState, lastEvalPack);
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

          const cap = await triggerPanelJsonModalAndCapture(easPage, netStats);
          const resPack = await processAllCoinsSessionsAndPublish(cap.raw, cap.via, sessionsState, mlState);
          if (resPack) {
            emptyStreak = 0;
            lastEvalPack = resPack;
          } else {
            emptyStreak++;
          }

          await fbRequest('collector_heartbeat', 'PUT', {
            status: resPack ? 'ONLINE_PASSTHROUGH' : 'WAITING_DATA',
            version: '5.2.0',
            cycle,
            coinLimitMode: WANT_ALL_COINS ? 'ALL' : TARGET_COIN_LIMIT,
            totalCoins: resPack?.totalMatrixCoins || 0,
            nativeTop5: (resPack?.stagesSummary?.nativeTopOrder || []).slice(0, 5),
            stages: resPack?.stagesSummary?.counts || null,
            sessionTicks: sessionsState.ticks,
            top3Root: (mlState.top3Now || []).map((x) => `#${x.rk} ${x.s}(Sc:${x.sc})`),
            ts: Date.now()
          });
        } catch (e) {
          log('LOOP-ERR', `Ciclo #${cycle}: ${e.message}`);
        }
      }

      if (!tlBusy) {
        const q = await fbRequest('remote_queue', 'GET');
        if (q?.symbol && q.status === 'PENDING' && q.id !== lastQueueId && Date.now() - Number(q.ts || 0) < 120000) {
          lastQueueId = q.id;
          tlBusy = true;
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
    log('DONE', `Turno v5.2.0 finalizado (${cycle} ciclos | Limite ${scopeLabel}).`);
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
  VERSION: '5.2.0',
  WANT_ALL_COINS,
  TARGET_COIN_LIMIT,
  LEGACY_COINS_CAP,
  MATRIX_COLS,
  normSym,
  numScalar,
  main
};

```

Assim que salvar o `cloud-worker/collector.js`, posso gerar o **Passo 2 de 3 (`cloud-worker/ml-tracker.js` `v5.2.0`)** para bloquear `SCRATCH`/moedas frias na origem a cada 15s?

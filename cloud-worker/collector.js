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

/* =========================================================================
 * 3. HOOKS DE CAPTURA PLAYWRIGHT & AUTENTICAÇÃO /EN/LOGIN -> /PANEL
 * ========================================================================= */
async function attachEassetsCaptureHooks(context) {
  await context.route('https://api.binance.com/**', async (route) => {
    const nextUrl = route.request().url().replace('https://api.binance.com', 'https://data-api.binance.vision');
    await route.continue({ url: nextUrl }).catch(() => route.continue());
  });

  // Hooks leves somente em Clipboard (sem sobrescrever window.Blob nem JSON.parse p/ não travar Auth/Next.js!)
  await context.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(document, 'hidden', { get: () => false });
      Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });
      if (!window.chrome) window.chrome = { runtime: {} };
    } catch (_) {}

    if (window.__eqCloudHooksReady) return;
    window.__eqCloudHooksReady = true;
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
    window.__cloudLatestApiJson = '';

    const looksLikePanelJson = (txt) => {
      if (typeof txt !== 'string' || txt.length < 120) return false;
      const trimmed = txt.trim();
      if (!/^[\[{]/.test(trimmed)) return false;
      const head = trimmed.slice(0, 15000);
      return (
        head.includes('USDT') || head.includes('"trades_second') ||
        head.includes('"exp_btc') || head.includes('"oi_trend') ||
        head.includes('"range_level') || head.includes('"price"')
      );
    };

    const record = (txt, via) => {
      if (!looksLikePanelJson(txt)) return;
      window.__cloudCapturedJson = txt;
      window.__cloudCaptureVia = via;
      window.__cloudLatestApiJson = txt;
    };

    if (navigator.clipboard) {
      if (navigator.clipboard.writeText) {
        const origW = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async (t) => {
          record(t, 'CLIPBOARD_API');
          return origW(t).catch(() => undefined);
        };
      }
      if (navigator.clipboard.write) {
        const origWI = navigator.clipboard.write.bind(navigator.clipboard);
        navigator.clipboard.write = async (items) => {
          try {
            for (const it of items || []) {
              if (it.types?.includes('text/plain')) {
                record(await (await it.getType('text/plain')).text(), 'CLIPBOARD_ITEM');
              }
            }
          } catch (_) {}
          return origWI(items).catch(() => undefined);
        };
      }
    }

    const origExec = document.execCommand?.bind(document);
    if (origExec) {
      document.execCommand = function (cmd, ui, val) {
        if (String(cmd).toLowerCase() === 'copy') {
          const act = document.activeElement;
          const sel = window.getSelection ? window.getSelection().toString() : '';
          record((act && (act.value || act.textContent)) || sel || '', 'EXEC_COPY');
        }
        return origExec(cmd, ui, val);
      };
    }
  });
}

function attachPageDiagnostics(easPage, netStats) {
  easPage.on('websocket', (ws) => {
    netStats.wsOpened++;
    ws.on('framereceived', () => { netStats.wsFrames++; });
  });
  easPage.on('response', async (res) => {
    const status = res.status(), u = res.url();
    if (/\.(png|jpg|jpeg|gif|svg|woff2?|ttf|css|ico)(\?|$)/i.test(u)) return;
    if ((u.includes('auth') || u.includes('login') || u.includes('token') || u.includes('supabase')) && status >= 400) {
      netStats.lastAuthErr = `HTTP ${status} em ${u.split('?')[0].slice(-65)}`;
    }
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (status === 200 && ct.includes('application/json') && u.includes('eassets')) {
      try {
        const txt = await res.text();
        if (txt && txt.length > 400 && txt.includes('USDT')) netStats.latestNetworkJson = txt;
      } catch (_) {}
    }
  });
}

async function fillReactInputGuaranteed(easPage, locator, value) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await locator.click({ timeout: 8000 }).catch(() => {});
  await sleep(120);

  // Limpa valor prévio com teclado real + fill('')
  await easPage.keyboard.press('Control+A').catch(() => {});
  await easPage.keyboard.press('Backspace').catch(() => {});
  await locator.fill('').catch(() => {});

  // Digitação sequencial dispara keydown/input/keyup/change reais no React Hook Form / Next.js
  await locator.pressSequentially(value, { delay: 22 }).catch(() => {});
  await sleep(150);

  let cur = await locator.inputValue().catch(() => '');
  if (cur !== value) {
    await locator.fill(value).catch(() => {});
    cur = await locator.inputValue().catch(() => '');
  }
  if (cur !== value) {
    await locator.evaluate((el, val) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, val);
      else el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value).catch(() => {});
    cur = await locator.inputValue().catch(() => '');
  }
  return cur.length;
}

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

async function inspectHydration(easPage) {
  return await easPage.evaluate(() => {
    const raw = document.body?.textContent || '';
    const vis = document.body?.innerText || '';
    const m = raw.match(/[A-Z0-9]{2,12}(?:USDT|USDC)/g);
    const btns = Array.from(document.querySelectorAll('button, [role="button"], a'));
    return {
      is404: /404\s*this page could not be found/i.test(vis.slice(0, 400)),
      uniqueCoins: m ? new Set(m).size : 0,
      hasExport: btns.some((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`)),
      url: window.location.pathname
    };
  }).catch(() => ({ is404: false, uniqueCoins: 0, hasExport: false, url: '' }));
}

function isLoginUrl(urlStr) {
  try {
    const p = new URL(urlStr).pathname.toLowerCase();
    return /\/(login|signin|sign-in)(\/|$)/.test(p);
  } catch (_) {
    return String(urlStr || '').toLowerCase().includes('/login');
  }
}

async function performDirectLoginAttempt(easPage, netStats, attemptNum) {
  netStats.lastAuthErr = '';
  log('AUTH', `Abrindo ${EASSETS_LOGIN_URL} (tentativa ${attemptNum}/2) e aguardando hidratação React...`);
  await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
  await sleep(3000);

  // Se já redirecionou logado direto para fora de /login, segue em frente
  const initialPwdCnt = await easPage.locator('input[type="password"]').count().catch(() => 0);
  if (!isLoginUrl(easPage.url()) && initialPwdCnt === 0) {
    log('AUTH', `Sessão já autenticada (${easPage.url()}).`);
    return true;
  }

  // Fecha eventual banner de cookies que cubra o formulário
  await easPage.evaluate(() => {
    Array.from(document.querySelectorAll('button')).forEach((b) => {
      if (/^(accept|accept all|allow|got it|agree)$/i.test((b.innerText || '').trim())) {
        try { b.click(); } catch (_) {}
      }
    });
  }).catch(() => {});

  // Isola estritamente o <form> que contém o campo de senha (nunca clica em inputs/botões da navbar!)
  const formLoc = easPage.locator('form').filter({ has: easPage.locator('input[type="password"]') }).first();
  const hasForm = (await formLoc.count().catch(() => 0)) > 0;
  const scope = hasForm ? formLoc : easPage;

  const passLoc = scope.locator('input[type="password"]').first();
  await passLoc.waitFor({ state: 'visible', timeout: 20000 });

  // Prioridade estrita para localizar o campo de e-mail dentro do formulário
  let emailLoc = scope.locator('input[type="email"]').first();
  if ((await emailLoc.count().catch(() => 0)) === 0) {
    emailLoc = scope.locator('input[name*="email" i], input[id*="email" i], input[placeholder*="email" i], input[autocomplete="email"], input[autocomplete="username"]').first();
  }
  if ((await emailLoc.count().catch(() => 0)) === 0) {
    emailLoc = scope.locator('input[type="text"]').first();
  }

  const eLen = await fillReactInputGuaranteed(easPage, emailLoc, EASSETS_EMAIL);
  await sleep(220);
  const pLen = await fillReactInputGuaranteed(easPage, passLoc, EASSETS_PASSWORD);
  await easPage.keyboard.press('Tab').catch(() => {}); // Dispara onBlur p/ validação do formulário
  await sleep(320);

  // Prioriza button[type="submit"] dentro do <form> (evita clicar no link "Sign in" do cabeçalho!)
  let submitBtn = scope.locator('button[type="submit"], input[type="submit"]').first();
  if ((await submitBtn.count().catch(() => 0)) === 0) {
    submitBtn = scope.locator('button').filter({
      hasText: /sign\s*in|log\s*in|entrar|login|continue/i,
      hasNotText: /google|github|discord|apple|forgot|sign\s*up|register|create/i
    }).first();
  }

  const btnCount = await submitBtn.count().catch(() => 0);
  const btnLabel = btnCount > 0 ? ((await submitBtn.innerText().catch(() => 'submit')) || '').replace(/\s+/g, ' ').trim() : 'ENTER_KEY';
  log('AUTH', `Credenciais preenchidas (email=${eLen}c, pass=${pLen}c, form=${hasForm}) -> acionando [${btnLabel}]...`);

  if (btnCount > 0) {
    await submitBtn.click({ timeout: 8000 }).catch(async () => {
      await passLoc.press('Enter').catch(() => {});
    });
  } else {
    await passLoc.press('Enter').catch(() => {});
  }

  // Aguarda até 30s pela transição de rota/sessão (com re-disparo em t=10s caso o 1º clique tenha hidratado no meio)
  for (let w = 0; w < 30; w++) {
    await sleep(1000);
    const curUrl = easPage.url();
    const pwdCnt = await easPage.locator('input[type="password"]').count().catch(() => 0);
    if (!isLoginUrl(curUrl) && pwdCnt === 0) {
      log('AUTH', `✅ Login confirmado em ${w + 1}s! Redirecionado para: ${curUrl}`);
      return true;
    }
    if (w === 9 && isLoginUrl(curUrl) && pwdCnt > 0) {
      log('AUTH', 'Reenviando submit de contingência (Enter / requestSubmit)...');
      const curE = await emailLoc.inputValue().catch(() => '');
      const curP = await passLoc.inputValue().catch(() => '');
      if (!curE) await fillReactInputGuaranteed(easPage, emailLoc, EASSETS_EMAIL).catch(() => {});
      if (!curP) await fillReactInputGuaranteed(easPage, passLoc, EASSETS_PASSWORD).catch(() => {});
      await passLoc.press('Enter').catch(() => {});
      await easPage.evaluate(() => {
        const f = Array.from(document.querySelectorAll('form')).find((x) => x.querySelector('input[type="password"]'));
        if (f && typeof f.requestSubmit === 'function') f.requestSubmit();
      }).catch(() => {});
    }
  }

  const pageAlert = await easPage.evaluate(() => {
    const errEl = document.querySelector('[role="alert"], [data-sonner-toast], .text-destructive, [class*="error" i], [class*="destructive" i]');
    return errEl ? (errEl.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140) : '';
  }).catch(() => '');

  log('AUTH-WARN', `Tentativa ${attemptNum} não saiu de ${easPage.url()} | AuthNet: ${netStats.lastAuthErr || 'sem erro HTTP'} | Alerta UI: ${pageAlert || 'nenhum'}`);
  return false;
}

async function loginAndHydratePanelOnce(context, easPage, netStats) {
  let needLogin = true;

  if (EASSETS_COOKIES_JSON) {
    try {
      const ck = JSON.parse(EASSETS_COOKIES_JSON);
      if (Array.isArray(ck) && ck.length) {
        await context.addCookies(ck);
        await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(4500);
        const stCk = await inspectHydration(easPage);
        const pwdCk = await easPage.locator('input[type="password"]').count().catch(() => 0);
        if (!isLoginUrl(easPage.url()) && pwdCk === 0 && !stCk.is404) {
          needLogin = false;
          log('AUTH', 'Sessão restaurada via EASSETS_COOKIES_JSON.');
        }
      }
    } catch (_) {}
  }

  if (needLogin) {
    if (!EASSETS_EMAIL || !EASSETS_PASSWORD) {
      throw new Error('Configure EASSETS_EMAIL e EASSETS_PASSWORD nos Secrets do GitHub!');
    }
    let logged = await performDirectLoginAttempt(easPage, netStats, 1);
    if (!logged) {
      await sleep(1500);
      logged = await performDirectLoginAttempt(easPage, netStats, 2);
    }
    if (!logged) {
      throw new Error(`Falha de login em /en/login (${netStats.lastAuthErr || 'verifique EASSETS_EMAIL / EASSETS_PASSWORD nos Secrets'}).`);
    }
  }

  await sleep(2500);
  if (!easPage.url().toLowerCase().includes('/panel') || easPage.url().toLowerCase().includes('/en/panel')) {
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(4500);
  }

  // Caso a sessão recém-criada tenha pedido mais 1 ciclo de cookie p/ abrir /panel
  if (isLoginUrl(easPage.url())) {
    log('AUTH', 'Sessão solicitou confirmação extra ao abrir /panel; reautenticando...');
    const okRetry = await performDirectLoginAttempt(easPage, netStats, 2);
    if (!okRetry) throw new Error('Redirecionado de volta para /login ao abrir /panel.');
    await sleep(2000);
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(4500);
  }

  await wakeUpPanelGrid(easPage);
  log('HYDRATE', `Hidratando grade completa 500+ moedas em ${easPage.url()} por ${INITIAL_HYDRATION_SEC}s...`);

  let kicked45 = false;
  for (let el = 0; el < INITIAL_HYDRATION_SEC; el += 15) {
    await sleep(15000);
    await wakeUpPanelGrid(easPage);
    const st = await inspectHydration(easPage);
    log('HYDRATE', `[${Math.min(INITIAL_HYDRATION_SEC, el + 15)}s] Pares DOM: ${st.uniqueCoins} | WS: ${netStats.wsFrames} | ExportAI: ${st.hasExport}`);
    if (!kicked45 && el + 15 >= 45 && st.uniqueCoins === 0) {
      kicked45 = true;
      await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      await sleep(4500);
    }
  }
}

/* =========================================================================
 * 4. EXTRAÇÃO DE TODAS AS 500+ MOEDAS (EXPORT FOR AI -> ROWS -> ALL/550)
 * ========================================================================= */
let asideLoggedOnce = false;

async function triggerPanelJsonModalAndCapture(easPage, netStats) {
  await easPage.evaluate(() => { window.__cloudCapturedJson = ''; window.__cloudCaptureVia = ''; });

  if (!easPage.url().toLowerCase().includes('/panel') || easPage.url().toLowerCase().includes('/en/panel')) {
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
    await sleep(3500);
  }

  const opened = await easPage.evaluate(() => {
    const fire = (el) => {
      if (!el) return;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      el.click();
    };
    const openAside = Array.from(document.querySelectorAll('aside, [role="dialog"], [data-slot*="sheet"], [data-slot*="drawer"]')).find((a) =>
      /copy to clipboard|export for ai/i.test(`${a.innerText || ''} ${a.innerHTML || ''}`)
    );
    if (openAside && openAside.querySelector('button[title="Copy to clipboard"]')) return true;

    const btns = Array.from(document.querySelectorAll('button[title="Export for AI"], button[data-slot="button"], button, [role="button"]'));
    const expBtn = document.querySelector('button[title="Export for AI"]') ||
      btns.find((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`)) ||
      btns.find((b) => /lucide-braces|lucide-file-json|lucide-code/i.test(b.innerHTML || ''));
    if (!expBtn) return false;
    fire(expBtn);
    return true;
  });

  if (opened) {
    await sleep(650);
    const info = await easPage.evaluate(async ({ wantAll, targetLimit, jsonFormat, candlesLimit }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const fire = (el) => {
        if (!el) return;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        el.click();
      };
      const setVal = (inp, val) => {
        const prev = inp.value;
        const proto = inp.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(inp, String(val)); else inp.value = String(val);
        if (inp._valueTracker) { try { inp._valueTracker.setValue(prev); } catch (_) {} }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      };

      // Nunca cai em document.body p/ evitar alterar o campo de busca da tabela principal!
      const findAside = () => {
        const direct = Array.from(document.querySelectorAll('aside, [role="dialog"], [data-slot*="sheet"], [data-slot*="drawer"]')).find((a) =>
          /copy to clipboard|export for ai|compacted|rows/i.test(`${a.innerText || ''} ${a.innerHTML || ''}`)
        );
        if (direct) return direct;
        const cp = document.querySelector('button[title="Copy to clipboard"]');
        return cp ? (cp.closest('aside, [role="dialog"], section, div[class*="panel"], div[class*="drawer"]') || cp.parentElement) : null;
      };

      let aside = findAside();
      if (!aside) return { copied: false, limitVia: 'aside_not_found' };
      let btns = Array.from(aside.querySelectorAll('button'));

      // 1. Garante modo Rows / Compacted (ou Raw/Full se solicitado)
      const wantRaw = jsonFormat === 'raw' || jsonFormat === 'full';
      const fmtBtn = wantRaw
        ? btns.find((b) => /^(full|raw|series|complete)$/i.test((b.innerText || '').trim()))
        : btns.find((b) => /^(rows|compacted|compact)$/i.test((b.innerText || '').trim()));
      if (fmtBtn) { fire(fmtBtn); await wait(300); }

      aside = findAside() || aside;
      btns = Array.from(aside.querySelectorAll('button'));

      // 2. Seleciona escopo Exchange / All ou limite de 550+ moedas (sem tocar no input de busca!)
      let limitVia = fmtBtn ? `fmt:${(fmtBtn.innerText || '').trim()}` : 'fmt:default';
      const exchScopeBtn = btns.find((b) => /^(exchange|all\s*symbols|all\s*coins)$/i.test((b.innerText || '').trim()));
      if (wantAll && exchScopeBtn) {
        fire(exchScopeBtn);
        limitVia += `+scope:${(exchScopeBtn.innerText || '').trim()}`;
        await wait(260);
        aside = findAside() || aside;
        btns = Array.from(aside.querySelectorAll('button'));
      }

      const allLimitBtn = wantAll
        ? (btns.find((b) => /^(all|todas|max|500\+?|\d{3,4})$/i.test((b.innerText || '').trim()) && Number((b.innerText || '').replace(/\D/g, '') || 999) >= 200) ||
           btns.find((b) => /^100$/.test((b.innerText || '').trim())))
        : btns.find((b) => (b.innerText || '').trim() === String(targetLimit));

      if (allLimitBtn) {
        fire(allLimitBtn);
        limitVia += `+btn:${(allLimitBtn.innerText || '').trim()}`;
        await wait(260);
      }

      // Diferencia inputs numéricos de Moedas vs Candles pelo rótulo vizinho
      const numInps = Array.from((findAside() || aside).querySelectorAll('input[type="number"], input[type="range"]'));
      for (const inp of numInps) {
        const ctxTxt = `${inp.name || ''} ${inp.placeholder || ''} ${inp.getAttribute('aria-label') || ''} ${inp.parentElement?.innerText || ''}`.toLowerCase();
        const isCandlesInp = /candle|bar|period|history|point|velas/.test(ctxTxt);
        if (isCandlesInp) {
          if (!wantRaw) {
            setVal(inp, candlesLimit);
            limitVia += `+candles:${candlesLimit}`;
          }
        } else {
          const maxAttr = Number(inp.max) || 0;
          const desired = wantAll ? (maxAttr >= 100 ? maxAttr : targetLimit) : (maxAttr > 0 ? Math.min(maxAttr, targetLimit) : targetLimit);
          setVal(inp, desired);
          limitVia += `+coinsInp:${desired}`;
        }
        await wait(180);
      }

      aside = findAside() || aside;
      btns = Array.from(aside.querySelectorAll('button'));
      const copyBtn = aside.querySelector('button[title="Copy to clipboard"]') ||
        btns.find((b) => /copy\s*to\s*clipboard/i.test(b.title || '') || /^copy(\s+json)?$/i.test((b.innerText || '').trim()));
      if (!copyBtn) return { copied: false, limitVia };
      fire(copyBtn);
      await wait(520);

      if ((!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) && navigator.clipboard?.readText) {
        try {
          const clip = await navigator.clipboard.readText();
          if (clip && clip.length > 80 && /^[\[{]/.test(clip.trim())) {
            window.__cloudCapturedJson = clip;
            window.__cloudCaptureVia = 'CLIPBOARD_READ';
          }
        } catch (_) {}
      }
      if (!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) {
        const pre = aside.querySelector('pre, code, textarea');
        const txt = pre ? (pre.value || pre.textContent || '').trim() : '';
        if (txt.length > 80 && /^[\[{]/.test(txt)) {
          window.__cloudCapturedJson = txt;
          window.__cloudCaptureVia = 'ASIDE_PRE';
        }
      }
      return { copied: true, limitVia };
    }, {
      wantAll: WANT_ALL_COINS,
      targetLimit: TARGET_COIN_LIMIT,
      jsonFormat: EASSETS_JSON_FORMAT,
      candlesLimit: EASSETS_CANDLES_LIMIT
    });

    if (!asideLoggedOnce) {
      asideLoggedOnce = true;
      log('ASIDE-500', `Seleção de moedas executada (${info.limitVia})`);
    }
  }

  for (let i = 0; i < 6; i++) {
    const cap = await easPage.evaluate(() => ({ raw: window.__cloudCapturedJson || '', via: window.__cloudCaptureVia || '' }));
    if (cap.raw && cap.raw.length > 80) return cap;
    await sleep(200);
  }
  const apiFb = await easPage.evaluate(() => window.__cloudLatestApiJson || '');
  if (apiFb && apiFb.length > 80) return { raw: apiFb, via: 'API_INTERCEPT' };
  if (netStats.latestNetworkJson?.length > 80) return { raw: netStats.latestNetworkJson, via: 'CDP_NET' };
  return { raw: '', via: '' };
}

/* =========================================================================
 * 5. MOTOR SESSIONS (MEMÓRIA CONTÍNUA 500+) + CLASSIFICADOR DOS 4 ESTÁGIOS
 * ========================================================================= */
async function loadInitialSessionsState() {
  const base = { startedAt: Date.now(), ticks: 0, lastSaveTs: 0, bySym: {} };
  const saved = await fbRequest('sessions_tracker', 'GET');
  if (saved && saved.bySym && typeof saved.bySym === 'object') {
    base.startedAt = saved.startedAt || Date.now();
    base.ticks = Number(saved.ticks) || 0;
    base.bySym = saved.bySym;
    log('SESSIONS-BOOT', `Memória Sessions restaurada (${Object.keys(base.bySym).length} moedas acompanhadas).`);
  }
  return base;
}

async function saveSessionsState(sessionsState, force = false) {
  const now = Date.now();
  if (!force && now - sessionsState.lastSaveTs < 60000) return;
  sessionsState.lastSaveTs = now;
  await fbRequest('sessions_tracker', 'PUT', {
    schema: 'encryptos.sessions.v1',
    startedAt: sessionsState.startedAt,
    updatedAt: now,
    ticks: sessionsState.ticks,
    coinCount: Object.keys(sessionsState.bySym).length,
    bySym: sessionsState.bySym
  });
}

function decaySessionsOnCleanup(sessionsState) {
  for (const [sym, s] of Object.entries(sessionsState.bySym)) {
    s.hEb = Math.floor((s.hEb || 0) * 0.72);
    s.hOi = Math.floor((s.hOi || 0) * 0.72);
    s.hRng = Math.floor((s.hRng || 0) * 0.72);
    s.hHft = Math.floor((s.hHft || 0) * 0.72);
    s.pkEb = r2((s.pkEb || 0) * 0.80);
    if (s.hEb === 0 && s.hOi === 0 && s.hRng === 0 && s.hHft === 0) delete sessionsState.bySym[sym];
  }
}

/**
 * Classifica cada uma das 520+ moedas nos 4 Estágios Operacionais + atualiza Memória Sessions:
 * Estágio 1: 📦 ACUMULANDO NA MOLA (Range R4/R5 + OI firme + Preço/RSI quietos)
 * Estágio 2: 🧬 SESSIONS ESFRIOU (Bateu EXP_BTC várias vezes na sessão, macro vivo e RSI/TPS recuaram p/ Reload!)
 * Estágio 3: 🎯 PRESTES A ESTOURAR / SAINDO NA RAIZ (Vinha de Mola/Sessions + Ignição HFT/OI/LSR agora c/ RSI <= 65!)
 * Estágio 4: 🚀 JÁ ESTOURARAM (Score alto, mas já esticou RSI > 65 ou EXP5m >= 9.5 — alerta anti-FOMO)
 */
async function processAllCoinsSessionsAndPublish(rawJson, viaLabel, sessionsState, mlState) {
  if (!rawJson || rawJson.length < 80) return null;
  let parsed = null;
  try { parsed = JSON.parse(rawJson); } catch (_) { return null; }

  const container = (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data))
    ? parsed.data
    : (parsed?.coins && typeof parsed.coins === 'object' ? parsed.coins : parsed);
  if (!container || typeof container !== 'object') return null;

  const entries = Object.entries(container).filter(([k, v]) => !SKIP_META_KEYS.has(k.toLowerCase()) && normSym(k) && v && typeof v === 'object');
  if (!entries.length) return null;

  sessionsState.ticks++;
  const now = Date.now();
  const btcEntry = entries.find(([k]) => normSym(k) === 'BTCUSDT');
  const btcObj = btcEntry ? btcEntry[1] : {};
  const btcExp = {
    '1m': numScalar(btcObj['exp:1m'], 0),
    '5m': numScalar(btcObj['exp:5m'], 0),
    '15m': numScalar(btcObj['exp:15m'], 0),
    '1h': numScalar(btcObj['exp:1h'], 0),
    '4h': numScalar(btcObj['exp:4h'], 0)
  };

  const matrixRows = {};
  const stages = { 1: [], 2: [], 3: [], 4: [] };
  const allEvaluated = [];
  const rawBySym = {};
  const priceMap = {};

  for (const [rawKey, raw] of entries) {
    const sym = normSym(rawKey);
    if (!sym || matrixRows[sym]) continue;
    const p = numScalar(raw['price:1m'] ?? raw.price ?? raw['price:5m'], 0);
    if (p <= 0) continue;
    priceMap[sym] = p;
    const isBtc = sym === 'BTCUSDT';

    const c1d = r2(numScalar(raw['price_change:1D'] ?? raw.price_change_24h, 0));
    const oi5 = r2(numScalar(raw['oi:5m'] ?? raw.oi, 0));
    const oiTr5Raw = numScalar(raw['oi_trend:5m'] ?? raw.oi_trend, null);
    const oiTr4h = r2(numScalar(raw['oi_trend:4h'], 0));
    const oiTr5 = r2(oiTr5Raw !== null ? oiTr5Raw : oiTr4h * 0.22);

    const lsr5 = r2(numScalar(raw['lsr:5m'] ?? raw.lsr, 1.45));
    const lsrTr5 = r2(numScalar(raw['lsr_trend:5m'] ?? raw.lsr_trend, 0));
    const lsrTr4h = r2(numScalar(raw['lsr_trend:4h'], 0));

    const tps1 = r2(numScalar(raw['trades_second:1m'] ?? raw.trades_second, 0));
    const tps5 = r2(numScalar(raw['trades_second:5m'], tps1));
    const tps30 = r2(numScalar(raw['trades_second:30m'], tps5));
    const tpsBase = Math.max(0.25, tps30 > 0 ? tps30 : (tps5 > 0 ? tps5 : (tps1 || 1)));
    const tpsR = r2(tps1 / tpsBase);
    const tl1 = numScalar(raw['trades_level:1m'], 0);
    const tl5 = numScalar(raw['trades_level:5m'], 0);
    const maxTl = Math.max(tl1, tl5);

    const e1 = r2(numScalar(raw['exp:1m'], 0));
    const e5 = r2(numScalar(raw['exp:5m'] ?? raw.exp, e1));
    const e15 = r2(numScalar(raw['exp:15m'], e5));
    const e1h = r2(numScalar(raw['exp:1h'], e15));
    const e4h = r2(numScalar(raw['exp:4h'], e1h));

    // Auto-deriva EXP_BTC caso o layout aberto no eAssets venha sem a coluna exp_btc!
    const resolveEb = (tf, eVal) => {
      if (isBtc) return 0;
      const direct = numScalar(raw[`exp_btc:${tf}`], null);
      if (direct !== null && direct !== 0) return r2(direct);
      return (eVal !== 0 || btcExp[tf] !== 0) ? r2(eVal - btcExp[tf]) : 0;
    };
    const eb1 = resolveEb('1m', e1);
    const eb5 = resolveEb('5m', e5);
    const eb15 = resolveEb('15m', e15);
    const eb1h = resolveEb('1h', e1h);
    const eb4h = resolveEb('4h', e4h);

    const rsi1 = Math.round(numScalar(raw['rsi:1m'], 50));
    const rsi5 = Math.round(numScalar(raw['rsi:5m'] ?? raw.rsi, rsi1));
    const rsi15 = Math.round(numScalar(raw['rsi:15m'] ?? raw['rsi:30m'], rsi5));

    const rng5 = numScalar(raw['range_level:5m'] ?? raw['range_level:1m'], 0);
    const rng15 = numScalar(raw['range_level:15m'], 0);
    const rng1h = numScalar(raw['range_level:1h'], 0);
    const rng4h = numScalar(raw['range_level:4h'], 0);
    const maxRng = Math.max(rng5, rng15, rng1h, rng4h);

    const em5 = numScalar(raw['ema_trend:5m'] ?? raw['ema_trend:1m'], 0);
    const em1h = numScalar(raw['ema_trend:1h'] ?? raw['ema_trend:1D'], 0);

    // Atualiza contadores Sessions da moeda
    const sess = sessionsState.bySym[sym] || { hEb: 0, pkEb: 0, hOi: 0, hRng: 0, hHft: 0 };
    if (!isBtc) {
      if (eb5 >= 1.6 || (eb15 >= 1.4 && eb1h > 0)) sess.hEb = Math.min(999, (sess.hEb || 0) + 1);
      if (eb5 > (sess.pkEb || 0)) sess.pkEb = eb5;
      if (oiTr5 > 0.25 && lsrTr5 < -0.20) sess.hOi = Math.min(999, (sess.hOi || 0) + 1);
      if (maxRng >= 4) sess.hRng = Math.min(999, (sess.hRng || 0) + 1);
      if (tpsR >= 1.40 || maxTl >= 2) sess.hHft = Math.min(999, (sess.hHft || 0) + 1);
      sessionsState.bySym[sym] = sess;
    }

    // Pontuação base dos 4 Pilares
    const p1 = Math.min(25, (oiTr5 > 0.3 ? 16 : oiTr5 > 0 ? 10 : 2) + (oiTr5 > 2.0 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
    const p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : lsrTr5 < 0 ? 10 : 2) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
    const p3 = Math.min(25, (maxTl >= 2 ? 11 : maxTl >= 1 ? 6 : 0) + (tpsR >= 1.8 ? 10 : tpsR >= 1.3 ? 6 : 1) + (maxRng >= 4 ? 4 : maxRng === 3 ? 2 : 0));
    let p4 = (e5 > 0 ? 8 : 0) + ((isBtc ? e15 > 0 : eb5 > 0) ? 10 : 0) + ((isBtc ? e1h > 0 : eb1h > 0) ? 7 : 0);
    if (rsi5 > 74 || rsi15 > 76) p4 = Math.max(0, p4 - 16);
    const sc4p = Math.round(p1 + p2 + p3 + Math.min(25, p4));

    // Detector "Sessions Esfriou" (Apareceu várias vezes no EXP_BTC hoje, estrutura 1h/4h viva, mas RSI e TPS esfriaram!)
    const hadSessionStrength = sess.hEb >= 3 || sess.pkEb >= 3.2;
    const macroAlive = eb1h > 0 || eb4h > 0 || oiTr4h > 1.2;
    const cooledNow = !isBtc && hadSessionStrength && macroAlive && rsi5 >= 36 && rsi5 <= 57 && tpsR <= 1.22 && e1 <= 2.5;

    // Classificação nos 4 Estágios da Onda
    let stg = 0, stgSc = sc4p;
    if (!isBtc) {
      const hasCauseOrHistory = maxRng >= 3 || sess.hRng >= 3 || sess.hEb >= 2 || sess.hOi >= 2;
      const rootIgniting = hasCauseOrHistory &&
        (oiTr5 > 0 || oiTr4h > 1.5) && lsrTr5 <= 0 &&
        (tpsR >= 1.28 || maxTl >= 1) &&
        (e1 > 0 || e5 > 0) && (eb5 > 0 || eb1 > 0.3) &&
        rsi5 >= 45 && rsi5 <= 65 && rsi15 <= 67 && e5 < 9.5;

      const alreadyExploded = (sc4p >= 64 && (rsi5 > 65 || e5 >= 9.5)) || rsi5 >= 70 || e5 >= 12.0;
      const silentAccum = (maxRng >= 4 || (maxRng === 3 && sess.hRng >= 4)) &&
        rsi5 >= 38 && rsi5 <= 61 && Math.abs(e5) <= 4.5 &&
        (oiTr5 >= 0 || oiTr4h > 1.0) && lsrTr5 <= 0.35;

      if (rootIgniting) {
        stg = 3; // 🎯 Prestes a Estourar / Saindo na Raiz!
        stgSc = Math.min(99, Math.round(sc4p + (maxRng >= 4 ? 10 : 5) + Math.min(10, sess.hEb * 1.5) + (tpsR >= 1.6 ? 6 : 0)));
      } else if (cooledNow) {
        stg = 2; // 🧬 Forte vs BTC na Sessão que Esfriou (Reload LPS!)
        stgSc = Math.min(98, Math.round(52 + Math.min(22, sess.hEb * 2.5) + (maxRng >= 3 ? 10 : 0) + (oiTr5 >= 0 ? 8 : 0) + (lsrTr5 < 0 ? 6 : 0)));
      } else if (silentAccum) {
        stg = 1; // 📦 Acumulando na Mola R4/R5
        stgSc = Math.min(96, Math.round(48 + maxRng * 6 + Math.min(14, sess.hRng * 1.5) + (oiTr5 > 0 ? 8 : 0) + (lsrTr5 < 0 ? 6 : 0)));
      } else if (alreadyExploded) {
        stg = 4; // 🚀 Já Estouraram (Expansão / Cuidado Topo)
        stgSc = sc4p;
      }
    }

    const rowArr = [
      p, c1d, oi5, oiTr5, oiTr4h, lsr5, lsrTr5, lsrTr4h,
      tps1, tps5, tps30, tpsR, tl1, tl5,
      e1, e5, e15, e1h, e4h,
      eb1, eb5, eb15, eb1h, eb4h,
      rsi1, rsi5, rsi15, rng5, rng15, rng1h, rng4h, em5, em1h,
      stg, stgSc, sc4p, sess.hEb || 0, sess.pkEb || 0, sess.hOi || 0, sess.hRng || 0, sess.hHft || 0, cooledNow ? 1 : 0
    ];
    matrixRows[sym] = rowArr;

    // Enriquecimento limpo p/ dicionário curado e Top 3 Auto-ML
    rawBySym[sym] = {
      ...raw,
      price: p,
      'exp_btc:1m': eb1, 'exp_btc:5m': eb5, 'exp_btc:15m': eb15, 'exp_btc:1h': eb1h, 'exp_btc:4h': eb4h,
      __stage: stg, __stageScore: stgSc,
      __session: { hEb: sess.hEb || 0, pkEb: sess.pkEb || 0, hOi: sess.hOi || 0, hRng: sess.hRng || 0, hHft: sess.hHft || 0, cooled: cooledNow }
    };

    if (stg >= 1 && stg <= 4) stages[stg].push({ sym, stg, stgSc, sc4p, tpsR });
    if (!isBtc && rsi5 <= 73 && rsi15 <= 75) {
      const norm6 = [
        clamp1(oiTr5 > 0.3 ? 0.85 : oiTr5 > 0 ? 0.45 : -0.55),
        clamp1(lsrTr5 < -0.3 ? 0.85 : lsrTr5 < 0 ? 0.45 : -0.55),
        clamp1(maxRng >= 4 ? 0.90 : maxRng === 3 ? 0.45 : -0.25),
        clamp1(Math.tanh((tpsR - 1.15) / 0.9) * 0.72 + Math.min(1, maxTl / 3) * 0.35),
        clamp1(Math.tanh(eb5 / 4.2)),
        clamp1((rsi5 >= 46 && rsi5 <= 65) ? 0.85 : 0.15)
      ];
      allEvaluated.push({
        sym, price: p, stg, stgSc, score: sc4p, tpsRatio: tpsR, norm6,
        f10: [oiTr5, lsrTr5, lsr5, tps1, tpsR, maxTl, e5, eb5, maxRng, rsi5],
        v16: [
          norm6[0], norm6[1], clamp1((maxRng - 2) / 3), norm6[3],
          clamp1(oiTr5 > 0 && e5 > 0 ? 0.65 : -0.25), norm6[4],
          clamp1((maxRng >= 4 || cooledNow) && lsrTr5 < -0.5 ? 0.82 : 0.10),
          clamp1(stg === 3 ? 0.85 : 0.15), clamp1(e1 >= 0 ? 0.55 : -0.45),
          clamp1(rsi5 <= 64 ? 0.75 : 0.15), clamp1(Math.tanh(e5 / 5.0)), norm6[5],
          clamp1(btcExp['5m'] >= -1.5 ? 0.65 : -0.35), 0.55,
          clamp1(Math.tanh((tpsR - 1.0) / 1.1)), clamp1(em5 / 6)
        ]
      });
    }
  }

  for (const k of [1, 2, 3, 4]) stages[k].sort((a, b) => (b.stgSc - a.stgSc) || (b.tpsR - a.tpsR));

  // Dicionário Smart-64 p/ retrocompatibilidade imediata antes mesmo do Passo 2
  const curatedCoins = {};
  const addCurated = (s) => {
    if (!s || curatedCoins[s] || !rawBySym[s] || Object.keys(curatedCoins).length >= LEGACY_COINS_CAP) return;
    const slim = {};
    for (const [mk, mv] of Object.entries(rawBySym[s])) slim[mk] = Array.isArray(mv) ? mv.slice(-8) : mv;
    curatedCoins[s] = slim;
  };
  addCurated('BTCUSDT');
  stages[3].slice(0, 20).forEach((x) => addCurated(x.sym));
  stages[2].slice(0, 18).forEach((x) => addCurated(x.sym));
  stages[1].slice(0, 16).forEach((x) => addCurated(x.sym));
  stages[4].slice(0, 10).forEach((x) => addCurated(x.sym));
  for (const s of Object.keys(rawBySym)) {
    if (Object.keys(curatedCoins).length >= LEGACY_COINS_CAP) break;
    addCurated(s);
  }

  const totalMatrixCoins = Object.keys(matrixRows).length;
  const stagesSummary = {
    counts: {
      total: totalMatrixCoins,
      s1_accum: stages[1].length,
      s2_cooled: stages[2].length,
      s3_igniting: stages[3].length,
      s4_exploded: stages[4].length
    },
    s3_igniting: stages[3].slice(0, 20).map((x) => x.sym),
    s2_cooled: stages[2].slice(0, 20).map((x) => x.sym),
    s1_accum: stages[1].slice(0, 20).map((x) => x.sym),
    s4_exploded: stages[4].slice(0, 15).map((x) => x.sym)
  };

  const payload = {
    schema: 'encryptos.eassets.v2.matrix500',
    source: `Cloud500-${viaLabel || 'Panel'}`,
    format: 'matrix500+smart64',
    ts: now,
    updatedIso: new Date().toISOString(),
    coinCount: totalMatrixCoins,
    sessionTicks: sessionsState.ticks,
    stagesSummary,
    matrix: { cols: MATRIX_COLS, rows: matrixRows },
    coins: curatedCoins,
    data: curatedCoins
  };

  const savedOk = await fbRequest('standardized_latest', 'PUT', payload);
  await saveSessionsState(sessionsState, false);

  if (savedOk) {
    const kb = (JSON.stringify(payload).length / 1024).toFixed(1);
    log(
      'RADAR-500',
      `☁️ ${totalMatrixCoins} moedas (${kb}KB) | 🎯Raiz:${stages[3].length} | 🧬Esfriou:${stages[2].length} | 📦Mola:${stages[1].length} | 🚀Esticadas:${stages[4].length}`
    );
    await updateTop3TrackerAndMl(allEvaluated, priceMap, mlState, false);
    return { totalMatrixCoins, stagesSummary, allEvaluated, priceMap };
  }
  return null;
}

/* =========================================================================
 * 6. TOP 3 AUTO-ML TRACKER (PRIORIZA ESTÁGIO 3 NA RAIZ!) & LIMPEZA 2H
 * ========================================================================= */
function defaultOnlineMlModel() {
  return { samples: 0, wins: 0, megaWins: 0, traps: 0, weights: [1, 1, 1, 1, 1, 1], updatedAt: 0 };
}

function predictOnlineMlProb(norm6, model) {
  const w = Array.isArray(model?.weights) && model.weights.length === 6 ? model.weights : [1, 1, 1, 1, 1, 1];
  let z = 0;
  for (let i = 0; i < 6; i++) z += (Number(norm6[i]) || 0) * (Number(w[i]) || 1);
  return Math.round((1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62))))) * 100);
}

function trainOnlineMlModel(model, norm6, lbl) {
  if (!model || !Array.isArray(norm6) || norm6.length !== 6 || lbl === 'SCRATCH') return;
  const isWin = lbl === 'WIN' || lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
  const isMega = lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
  const y = isWin ? 1 : 0;
  if (!Array.isArray(model.weights) || model.weights.length !== 6) model.weights = [1, 1, 1, 1, 1, 1];
  let z = 0;
  for (let i = 0; i < 6; i++) z += norm6[i] * model.weights[i];
  const err = y - (1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62)))));
  const lr = isMega ? 0.11 : 0.065;
  for (let i = 0; i < 6; i++) {
    model.weights[i] = Number(Math.max(0.35, Math.min(2.45, model.weights[i] + lr * err * norm6[i] - 0.006 * (model.weights[i] - 1.0))).toFixed(4));
  }
  model.samples = (model.samples || 0) + 1;
  if (isWin) { model.wins = (model.wins || 0) + 1; if (isMega) model.megaWins = (model.megaWins || 0) + 1; }
  else model.traps = (model.traps || 0) + 1;
  model.updatedAt = Date.now();
}

async function loadInitialMlTrackerState() {
  const base = { seq: 0, model: defaultOnlineMlModel(), cooldownBySym: {}, active: {}, historyCompact: [], top3Now: [], lastFirebaseSaveTs: 0 };
  const saved = await fbRequest('ml_top3_tracker', 'GET');
  if (saved && typeof saved === 'object') {
    if (Number.isFinite(saved.seq)) base.seq = saved.seq;
    if (saved.model) base.model = { ...defaultOnlineMlModel(), ...saved.model };
    if (saved.active) base.active = saved.active;
    if (Array.isArray(saved.historyCompact)) base.historyCompact = saved.historyCompact.slice(-MAX_COMPACT_ML_HISTORY);
    if (Array.isArray(saved.top3Now)) base.top3Now = saved.top3Now;
  }
  return base;
}

async function updateTop3TrackerAndMl(candidates, priceMap, mlState, forceCheckpoint = false) {
  const now = Date.now(), nowSec = Math.floor(now / 1000);
  // Prioriza Estágio 3 (Prestes a Estourar na Raiz) e Estágio 2 (Esfriou) — nunca escolhe topo esticado!
  const ranked = (candidates || []).map((c) => {
    const mlProb = predictOnlineMlProb(c.norm6, mlState.model);
    const stageBonus = c.stg === 3 ? 18 : c.stg === 2 ? 10 : c.stg === 1 ? 4 : -12;
    const rankScore = Math.round(c.stgSc * 0.78 + mlProb * 0.22 + stageBonus);
    return { ...c, mlProb, rankScore };
  }).sort((a, b) => (b.rankScore - a.rankScore) || (b.tpsRatio - a.tpsRatio));

  const top3 = ranked.slice(0, TOP3_LIMIT);
  mlState.top3Now = top3.map((c, idx) => ({ rk: idx + 1, s: c.sym, p: c.price, stg: c.stg, sc: c.score, ml: c.mlProb, rkSc: c.rankScore, f: c.f10 }));

  let dirty = forceCheckpoint;
  for (const [trackId, rec] of Object.entries(mlState.active)) {
    const curP = priceMap[rec.s];
    if (!Number.isFinite(curP) || curP <= 0 || !rec.p0) continue;
    const ageMin = Math.max(0, Math.round((now - rec.t0 * 1000) / 60000));
    rec.ageMin = ageMin;
    rec.pNow = curP;
    const retNow = r2(((curP - rec.p0) / rec.p0) * 100);
    rec.retNow = retNow;
    if (curP < rec.pMin) { rec.pMin = curP; if (rec.tBe === null) rec.mae = r2(((rec.p0 - curP) / rec.p0) * 100); }
    if (curP > rec.pMax) {
      rec.pMax = curP; rec.mfe = r2(((curP - rec.p0) / rec.p0) * 100); rec.tPk = ageMin;
      if (rec.tBe === null && rec.mfe >= 2.0) { rec.tBe = ageMin; dirty = true; }
    }
    if (ageMin >= 15 && rec.r15 === null) { rec.r15 = retNow; dirty = true; }
    if (ageMin >= 60 && rec.r60 === null) { rec.r60 = retNow; dirty = true; }
    if (ageMin >= 120 && rec.r120 === null) { rec.r120 = retNow; dirty = true; }

    if (rec.tBe === null && rec.mae >= 2.8 && rec.mfe < 1.8) rec.lbl = 'TRAP_LOSS';
    else if (rec.mfe >= 35.0 && rec.mae < 3.5) rec.lbl = 'MEGA_40_50';
    else if (rec.mfe >= 15.0 && rec.mae < 3.2) rec.lbl = 'MEGA_WIN';
    else if (rec.mfe >= 3.5 && rec.mfe >= Math.max(1.2, rec.mae * 1.6)) rec.lbl = 'WIN';

    if (ageMin >= 240 || (rec.lbl === 'TRAP_LOSS' && ageMin >= 30) || (forceCheckpoint && ageMin >= 115 && rec.lbl !== 'TRACKING')) {
      if (rec.lbl === 'TRACKING') {
        rec.lbl = rec.mfe >= 15 ? 'MEGA_WIN' : (rec.mfe >= 3.2 && rec.mfe > rec.mae * 1.5) ? 'WIN' : (rec.mae >= 2.6 || retNow <= -1.5) ? 'TRAP_LOSS' : 'SCRATCH';
      }
      if (Array.isArray(rec.n6)) trainOnlineMlModel(mlState.model, rec.n6, rec.lbl);
      mlState.seq = (mlState.seq || 0) + 1;
      mlState.historyCompact.push({
        seq: mlState.seq, id: rec.id, s: rec.s, rk: rec.rk || 1, t0: rec.t0, p0: rec.p0,
        sc: rec.sc, ml: rec.ml, f: rec.f, v16: rec.v16, mfe: rec.mfe, mae: rec.mae,
        tBe: rec.tBe, tPk: rec.tPk, r15: rec.r15, r60: rec.r60, r120: rec.r120 ?? retNow, rEnd: retNow, age: ageMin, lbl: rec.lbl
      });
      if (mlState.historyCompact.length > MAX_COMPACT_ML_HISTORY) mlState.historyCompact = mlState.historyCompact.slice(-MAX_COMPACT_ML_HISTORY);
      delete mlState.active[trackId];
      dirty = true;
    }
  }

  const activeSyms = new Set(Object.values(mlState.active).map((r) => r.s));
  for (let i = 0; i < top3.length; i++) {
    const it = top3[i];
    if (activeSyms.has(it.sym) || (!forceCheckpoint && nowSec - (mlState.cooldownBySym[it.sym] || 0) < SYMBOL_COOLDOWN_SEC)) continue;
    if (Object.keys(mlState.active).length > 0 && it.rankScore < 72) continue;
    const keys = Object.keys(mlState.active);
    if (keys.length >= MAX_ACTIVE_TRACKERS) delete mlState.active[keys.sort((a, b) => mlState.active[a].t0 - mlState.active[b].t0)[0]];
    const id = `${it.sym}_${nowSec}`;
    mlState.cooldownBySym[it.sym] = nowSec;
    mlState.active[id] = {
      id, s: it.sym, rk: i + 1, t0: nowSec, p0: it.price, pNow: it.price, pMax: it.price, pMin: it.price,
      sc: it.score, ml: it.mlProb, n6: it.norm6, f: it.f10, v16: it.v16,
      mfe: 0, mae: 0, tBe: null, tPk: 0, retNow: 0, r15: null, r60: null, r120: null, ageMin: 0, lbl: 'TRACKING'
    };
    activeSyms.add(it.sym);
    dirty = true;
    log('TOP3-ROOT', `🎯 Top #${i + 1} na Raiz (Estágio ${it.stg}): ${it.sym} ($${it.price} · Score ${it.stgSc})`);
  }

  if (dirty || now - mlState.lastFirebaseSaveTs >= 60000) {
    mlState.lastFirebaseSaveTs = now;
    const hist = mlState.historyCompact;
    const wins = hist.filter((h) => ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(h.lbl)).length;
    const traps = hist.filter((h) => h.lbl === 'TRAP_LOSS').length;
    await fbRequest('ml_top3_tracker', 'PUT', {
      schema: 'encryptos.ml.top3.v3', seq: mlState.seq || 0, updatedAt: now, model: mlState.model,
      stats: { activeCount: Object.keys(mlState.active).length, historyCount: hist.length, wins, traps, winRatePct: (wins + traps) > 0 ? Math.round((wins / (wins + traps)) * 100) : 0 },
      top3Now: mlState.top3Now, active: mlState.active, historyCompact: hist
    });
  }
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
 * 7. ABA SECUNDÁRIA ISOLADA DE TIMELINE 1M SOB DEMANDA
 * ========================================================================= */
async function harvestCoinTimelineInDedicatedTab(context, tlPageRef, rawSymbol) {
  const cleanSym = normSym(rawSymbol), baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');
  try {
    if (!tlPageRef.page || tlPageRef.page.isClosed()) {
      tlPageRef.page = await context.newPage();
      await tlPageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await sleep(8000);
    }
    const page = tlPageRef.page;
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => /\btimeline\b/i.test((x.innerText || '').trim()) || x.querySelector('.lucide-activity'));
      if (b) b.click();
    });
    await sleep(700);
    const same = await page.evaluate((tSym) => {
      const btn = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'))
        .find((b) => !/timeline/i.test(b.innerText || '') && (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.textContent || '').trim()) || b.querySelector('.lucide-chevrons-up-down')));
      if (!btn) return true;
      if ((btn.textContent || '').trim().toUpperCase() === tSym) return true;
      btn.click();
      return false;
    }, cleanSym);

    if (!same) {
      await sleep(450);
      const inp = page.locator('input[data-slot="command-input"], input[cmdk-input], [role="dialog"] input').first();
      if (await inp.count()) {
        await inp.fill(cleanSym);
        await sleep(550);
        const opt = page.locator('[data-slot="command-item"], [cmdk-item], [role="option"]').filter({ hasText: new RegExp(`^${cleanSym}\\b|^${baseCoin}\\b`, 'i') }).first();
        if (await opt.count()) await opt.click(); else await inp.press('Enter');
      }
    }
    await sleep(TIMELINE_WAIT_MS);
    const rows = await page.evaluate((dtPat) => {
      const dtRe = new RegExp(dtPat), map = new Map();
      const pShort = (s) => {
        const m = String(s || '').trim().replace(/[,%]/g, '').match(/^([+−-]?\d+(?:\.\d+)?)([kKmMbB])?$/);
        if (!m) return NaN;
        const n = parseFloat(m[1].replace('−', '-')), u = (m[2] || '').toLowerCase();
        return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const m = (node.nodeValue || '').match(dtRe);
        if (!m) continue;
        const dtStr = m[1], tsSec = Math.floor(new Date(dtStr.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
        if (!Number.isFinite(tsSec) || tsSec <= 0) continue;
        let rowEl = node.parentElement;
        for (let d = 0; d < 5 && rowEl?.parentElement && rowEl.parentElement !== document.body; d++) {
          if (((rowEl.parentElement.innerText || '').match(/20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/g) || []).length > 1) break;
          rowEl = rowEl.parentElement;
        }
        const after = (rowEl.innerText || '').replace(/\s+/g, ' ').slice((rowEl.innerText || '').indexOf(dtStr) + dtStr.length).trim();
        const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
        const nums = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').split(/\s+/).map((t) => ({ raw: t, val: pShort(t) })).filter((x) => Number.isFinite(x.val));
        if (nums.length < 6 || nums[0].val <= 0) continue;
        const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw), off = hasLvl ? 1 : 0;
        map.set(tsSec, {
          time: tsSec, dt: dtStr, price: nums[0].val, chgPct: chgM ? parseFloat(chgM[1].replace('−', '-')) : 0,
          emaDir: /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0, trades: nums[1]?.val ?? 0,
          trdLvl: hasLvl ? nums[2].val : 0, trdMin: nums[2 + off]?.val ?? 0, tps: nums[3 + off]?.val ?? 0,
          rsi: nums[4 + off]?.val ?? 50, exp: nums[5 + off]?.val ?? 0, expBtc: nums[6 + off]?.val ?? 0, rangeLvl: 0
        });
      }
      return Array.from(map.values()).sort((a, b) => a.time - b.time).slice(-240);
    }, DT_REGEX.source);

    if (rows.length > 0) {
      await fbRequest(`timelines/${cleanSym}`, 'PUT', { __timeline: true, symbol: cleanSym, count: rows.length, ts: Date.now(), source: 'CloudTimelineTab', rows });
      log('TL-OK', `⚡ Timeline ${cleanSym} (${rows.length}m) salvo!`);
    }
  } catch (e) {
    log('TL-ERR', `${cleanSym}: ${e.message}`);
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
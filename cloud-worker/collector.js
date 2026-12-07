/**
 * ENCRYPTOS CLOUD COLLECTOR v4.7 — cloud-worker/collector.js
 * Rota Real https://eassets.ai/panel + Login https://eassets.ai/en/login + Re-query Rows 50 Moedas
 */

'use strict';

const { chromium } = require('playwright');

/* =========================================================================
 * 1. CONFIGURAÇÕES DO ROBÔ NA NUVEM
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');

const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const EASSETS_EMAIL = String(process.env.EASSETS_EMAIL || '').trim();
const EASSETS_PASSWORD = String(process.env.EASSETS_PASSWORD || '').trim();
const EASSETS_COOKIES_JSON = String(process.env.EASSETS_COOKIES_JSON || '').trim();

const INITIAL_HYDRATION_SEC = Math.max(40, Number(process.env.INITIAL_HYDRATION_SEC || 120));
const PANEL_LOOP_MS = Math.max(10000, Number(process.env.PANEL_LOOP_SEC || 15) * 1000);
const EASSETS_COIN_LIMIT = Math.max(10, Number(process.env.EASSETS_COIN_LIMIT || 50));
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').toLowerCase();

const MAX_RUN_MINUTES = Math.max(10, Number(process.env.MAX_RUN_MINUTES || 55));
const TIMELINE_WAIT_MS = 15000;

// IMPORTANTE: O painel real é /panel (sem /en/), enquanto o login é /en/login!
const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
const EASSETS_LOGIN_URL = 'https://eassets.ai/en/login';

const SKIP_META_KEYS = new Set([
  'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope',
  'symbols', 'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount'
]);

const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

/* =========================================================================
 * 2. UTILITÁRIOS (log, sleep, normSym, fbRequest)
 * ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [${tag}] ${msg}`);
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
  if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|BUSD|FDUSD|USD)$/.test(s)) {
    s += 'USDT';
  }
  return /^[A-Z0-9]{4,22}$/.test(s) ? s : '';
}

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL || !FIREBASE_DB_URL.startsWith('https://')) return null;
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQ}`;

  try {
    const opts = {
      method,
      headers: { Accept: 'application/json' }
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
 * 3. HOOKS ANTI-BOT + VISIBILIDADE ATIVA + CAPTURA (CLIPBOARD + BLOB + REDE)
 * ========================================================================= */
async function attachEassetsCaptureHooks(context) {
  await context.route('https://api.binance.com/**', async (route) => {
    const newUrl = route.request().url().replace('https://api.binance.com', 'https://data-api.binance.vision');
    await route.continue({ url: newUrl }).catch(() => route.continue());
  });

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
      const head = txt.slice(0, 15000);
      return /^[\[{]/.test(txt.trim()) && (
        head.includes('USDT') ||
        head.includes('"trades_second') ||
        head.includes('"exp_btc') ||
        head.includes('"oi_trend') ||
        head.includes('"range_level') ||
        head.includes('"price"')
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
        const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async function (t) {
          record(t, 'CLIPBOARD_API');
          return origWrite(t).catch(() => undefined);
        };
      }
      if (navigator.clipboard.write) {
        const origWriteItems = navigator.clipboard.write.bind(navigator.clipboard);
        navigator.clipboard.write = async function (items) {
          try {
            for (const item of items || []) {
              if (item.types && item.types.includes('text/plain')) {
                const blob = await item.getType('text/plain');
                const txt = await blob.text();
                record(txt, 'CLIPBOARD_ITEM');
              }
            }
          } catch (_) {}
          return origWriteItems(items).catch(() => undefined);
        };
      }
    }

    const origExec = document.execCommand?.bind(document);
    if (origExec) {
      document.execCommand = function (cmd, showUI, val) {
        if (String(cmd).toLowerCase() === 'copy') {
          const active = document.activeElement;
          const sel = window.getSelection ? window.getSelection().toString() : '';
          const candidate = (active && (active.value || active.textContent)) || sel || '';
          record(candidate, 'EXEC_COPY');
        }
        return origExec(cmd, showUI, val);
      };
    }

    const OrigBlob = window.Blob;
    window.Blob = function (parts, opts) {
      const b = new OrigBlob(parts, opts);
      try {
        if (Array.isArray(parts) && b.size > 120 && b.size < 25000000) {
          const joined = parts.map((p) => (typeof p === 'string' ? p : '')).join('');
          record(joined, 'BLOB_EXPORT');
        }
      } catch (_) {}
      return b;
    };
    window.Blob.prototype = OrigBlob.prototype;

    const origParse = JSON.parse;
    JSON.parse = function (txt, rev) {
      const res = origParse.call(this, txt, rev);
      if (typeof txt === 'string' && txt.length > 300 && txt.length < 25000000) {
        try {
          if (looksLikePanelJson(txt)) {
            window.__cloudLatestApiJson = txt;
          }
        } catch (_) {}
      }
      return res;
    };
  });
}

function attachPageDiagnostics(easPage, netStats) {
  easPage.on('websocket', (ws) => {
    netStats.wsOpened++;
    log('WS-OPEN', `Stream conectado (${netStats.wsOpened}): ${ws.url().slice(0, 95)}`);
    ws.on('framereceived', () => { netStats.wsFrames++; });
    ws.on('close', () => log('WS-CLOSE', `Stream fechado: ${ws.url().slice(0, 85)}`));
  });

  easPage.on('response', async (res) => {
    const status = res.status();
    const method = res.request().method();
    const u = res.url();
    if (/\.(png|jpg|jpeg|gif|svg|woff2?|ttf|css|ico)(\?|$)/i.test(u)) return;

    if (netStats.inAuthPhase && method === 'POST') {
      const cleanUrl = u.split('?')[0].slice(0, 95);
      let bodyPreview = '';
      if (status >= 400) {
        bodyPreview = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 140);
      }
      log('AUTH-NET', `POST ${cleanUrl} -> HTTP ${status}${bodyPreview ? ` (${bodyPreview})` : ''}`);
    }

    if (status >= 400 && netStats.warnCount < 20) {
      netStats.warnCount++;
      let errSnippet = '';
      if (u.includes('login') || u.includes('auth') || u.includes('eassets') || status === 451) {
        errSnippet = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 150);
      }
      log('NET-WARN', `HTTP ${status} em ${u.slice(0, 100)}${errSnippet ? ` -> ${errSnippet}` : ''}`);
      return;
    }

    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (status === 200 && ct.includes('application/json') && u.includes('eassets')) {
      try {
        const txt = await res.text();
        if (txt && txt.length > 400 && txt.includes('USDT')) {
          netStats.apiJsonCount++;
          netStats.latestNetworkJson = txt;
        }
      } catch (_) {}
    }
  });

  easPage.on('pageerror', (err) => {
    if (netStats.warnCount < 20) {
      netStats.warnCount++;
      log('PAGE-ERR', err.message.slice(0, 160));
    }
  });
}

/* =========================================================================
 * 4. LOGIN EM /EN/LOGIN -> NAVEGAÇÃO REAL PARA /PANEL -> HIDRATAÇÃO 120S
 * ========================================================================= */
async function fillInputGuaranteed(locator, value) {
  await locator.click({ timeout: 8000 }).catch(() => {});
  await locator.fill('');
  await locator.fill(value);
  let cur = await locator.inputValue().catch(() => '');
  if (cur !== value) {
    await locator.fill('');
    await locator.pressSequentially(value, { delay: 30 });
    cur = await locator.inputValue().catch(() => '');
  }
  return cur.length;
}

async function submitLoginAttempt(easPage, emailValue, passwordValue) {
  const passLoc = easPage.locator('input[type="password"]').first();
  await passLoc.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});

  const emailLoc = easPage.locator(
    'input[type="email"], input[name*="email" i], input[autocomplete="email"], input[placeholder*="email" i], input:not([type="password"]):not([type="hidden"]):not([type="checkbox"])'
  ).first();

  if ((await emailLoc.count()) === 0 || (await passLoc.count()) === 0) {
    return { ok: false, reason: 'inputs-not-found' };
  }

  const emailLen = await fillInputGuaranteed(emailLoc, emailValue);
  await sleep(200);
  const passLen = await fillInputGuaranteed(passLoc, passwordValue);
  await sleep(350);

  // Seleciona EXCLUSIVAMENTE o botão cujo texto exato é "Sign in" / "Log in" / "Entrar" (evita clicar em ícone de mostrar senha ou botão EN)
  const signInExactBtn = easPage.locator('button').filter({
    hasText: /^\s*(Sign in|Log in|Login|Entrar|Continue)\s*$/i
  }).first();

  let clickedLabel = '';
  if ((await signInExactBtn.count().catch(() => 0)) > 0) {
    clickedLabel = (await signInExactBtn.innerText().catch(() => 'Sign in')).trim();
    await signInExactBtn.click();
  } else {
    const submitFallback = easPage.locator('form button[type="submit"], button[type="submit"]').first();
    if ((await submitFallback.count().catch(() => 0)) > 0) {
      clickedLabel = 'button[type=submit]';
      await submitFallback.click();
    } else {
      clickedLabel = 'Enter-Key';
      await passLoc.press('Enter');
    }
  }

  log('AUTH-SUBMIT', `Credenciais preenchidas (email=${emailLen} chars, senha=${passLen} chars) -> Acionado: "${clickedLabel}"`);

  for (let w = 0; w < 22; w++) {
    await sleep(1000);
    const curUrl = easPage.url().toLowerCase();
    const pwdCount = await easPage.locator('input[type="password"]').count().catch(() => 0);

    const toastErr = await easPage.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('[role="alert"], [data-sonner-toast], .toast, form p, form span, [class*="error" i], [class*="destructive" i]'));
      for (const el of nodes) {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (t && t.length > 3 && t.length < 160 && /invalid|incorrect|wrong|error|failed|blocked|verify|captcha|too many|not found|unauthorized/i.test(t)) {
          return t;
        }
      }
      return '';
    }).catch(() => '');

    if (toastErr && w >= 2) {
      return { ok: false, reason: `Mensagem da tela: ${toastErr}` };
    }

    if (pwdCount === 0 && !curUrl.includes('/login') && !curUrl.includes('/signin')) {
      return { ok: true, landedUrl: easPage.url() };
    }
  }

  return { ok: false, reason: `timeout-still-on-${easPage.url()}` };
}

async function inspectPanelHydrationState(easPage) {
  return await easPage.evaluate(() => {
    const rawText = document.body?.textContent || '';
    const visText = document.body?.innerText || '';
    const is404 = /404\s*this page could not be found/i.test(visText.slice(0, 400));

    const pairMatches = rawText.match(/[A-Z0-9]{2,12}(?:USDT|USDC)/g);
    const uniqueCoins = pairMatches ? new Set(pairMatches).size : 0;

    const rows = document.querySelectorAll('tbody tr, [role="row"], [data-row-index], [data-index]');
    const rowCount = rows ? rows.length : 0;

    const majorsFound = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'].filter((m) =>
      new RegExp(`${m}\\s*USDT`, 'i').test(rawText)
    ).length;

    const btns = Array.from(document.querySelectorAll('button, [role="button"], a'));
    const hasExport = btns.some((b) =>
      /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`)
    );

    const visibleBtns = btns
      .map((b) => (b.title || b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim())
      .filter((t) => t.length > 0 && t.length <= 36)
      .slice(0, 14);

    return {
      is404,
      uniqueCoins,
      rowCount,
      majorsFound,
      hasExport,
      url: window.location.pathname + window.location.search,
      visibleBtns
    };
  }).catch(() => ({ is404: false, uniqueCoins: 0, rowCount: 0, majorsFound: 0, hasExport: false, url: '', visibleBtns: [] }));
}

async function wakeUpPanelGridAndDismissPopups(easPage) {
  await easPage.bringToFront().catch(() => {});
  await easPage.evaluate(() => {
    const dismissBtns = Array.from(document.querySelectorAll('button')).filter((b) => {
      const t = (b.innerText || '').trim();
      return /^(accept|accept all|got it|i understand|dismiss|continue to panel)$/i.test(t);
    });
    for (const b of dismissBtns) {
      try { b.click(); } catch (_) {}
    }
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('resize'));
  }).catch(() => {});

  await easPage.mouse.move(640, 380).catch(() => {});
  await easPage.mouse.wheel(0, 260).catch(() => {});
  await sleep(250);
  await easPage.mouse.wheel(0, -260).catch(() => {});
}

async function ensureOnRealPanelRoute(easPage) {
  await sleep(3000);

  const checkPath = () => {
    try {
      return new URL(easPage.url()).pathname.toLowerCase();
    } catch (_) {
      return '';
    }
  };

  if (checkPath() !== '/panel') {
    const panelLink = easPage.locator('a[href="/panel"], a[href$="/panel"], a:has-text("Panel"), button:has-text("Open Panel")').first();
    if ((await panelLink.count().catch(() => 0)) > 0) {
      log('NAV', 'Clicando no atalho interno para entrar em https://eassets.ai/panel...');
      await panelLink.click().catch(() => {});
      await easPage.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
      await sleep(3500);
    }
  }

  if (checkPath() !== '/panel') {
    log('NAV', `Abrindo painel real ${EASSETS_PANEL_URL}...`);
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(4500);
  }
}

async function loginAndHydratePanelOnce(context, easPage, netStats) {
  if (EASSETS_COOKIES_JSON) {
    try {
      const cookies = JSON.parse(EASSETS_COOKIES_JSON);
      if (Array.isArray(cookies) && cookies.length) {
        await context.addCookies(cookies);
        log('AUTH', `Cookies restaurados (${cookies.length} itens).`);
      }
    } catch (_) {
      log('WARN', 'EASSETS_COOKIES_JSON inválido; seguindo com login via e-mail e senha.');
    }
  }

  log('NAV', `Acessando ${EASSETS_PANEL_URL}...`);
  await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await sleep(4000);

  const checkNeedsAuth = async () => {
    const u = easPage.url().toLowerCase();
    if (u.includes('/login') || u.includes('/signin')) return true;
    const pwdCnt = await easPage.locator('input[type="password"]').count().catch(() => 0);
    if (pwdCnt > 0) return true;
    const st = await inspectPanelHydrationState(easPage);
    if (st.is404 || !u.includes('/panel')) return true;
    return false;
  };

  if (await checkNeedsAuth()) {
    if (!EASSETS_EMAIL || !EASSETS_PASSWORD) {
      throw new Error('Secrets EASSETS_EMAIL e EASSETS_PASSWORD não configurados no GitHub!');
    }

    if (!easPage.url().toLowerCase().includes('/login')) {
      log('AUTH', `Abrindo tela de login ${EASSETS_LOGIN_URL}...`);
      await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await sleep(2500);
    }

    const emailCandidates = [EASSETS_EMAIL];
    if (EASSETS_EMAIL.toLowerCase() !== EASSETS_EMAIL) {
      emailCandidates.push(EASSETS_EMAIL.toLowerCase());
    }

    netStats.inAuthPhase = true;
    let authSuccess = false;

    for (let idx = 0; idx < emailCandidates.length; idx++) {
      const candidateEmail = emailCandidates[idx];
      log('AUTH', `Tentativa ${idx + 1}/${emailCandidates.length} em ${easPage.url()} (${candidateEmail.slice(0, 3)}***)...`);
      const res = await submitLoginAttempt(easPage, candidateEmail, EASSETS_PASSWORD);
      if (res.ok) {
        log('AUTH-OK', `Login aprovado! Redirecionado para: ${res.landedUrl}`);
        authSuccess = true;
        break;
      }
      log('AUTH-WARN', `Tentativa ${idx + 1} não concluiu (${res.reason}).`);
      if (idx + 1 < emailCandidates.length) {
        await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await sleep(2500);
      }
    }
    netStats.inAuthPhase = false;

    if (!authSuccess) {
      const screenTxt = await easPage.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 420)).catch(() => '');
      throw new Error(`Não saiu de /en/login após enviar credenciais. Tela: ${screenTxt}`);
    }

    await ensureOnRealPanelRoute(easPage);
  }

  if (easPage.url().toLowerCase().includes('/login')) {
    throw new Error(`Sessão voltou para ${easPage.url()} ao abrir ${EASSETS_PANEL_URL}.`);
  }

  await wakeUpPanelGridAndDismissPopups(easPage);
  log('HYDRATE', `Painel autenticado em ${easPage.url()}! Aguardando ${INITIAL_HYDRATION_SEC}s para carregar todas as 500+ moedas e colunas...`);

  let reloadedOnceAt45s = false;

  for (let elapsed = 0; elapsed < INITIAL_HYDRATION_SEC; elapsed += 15) {
    await sleep(15000);
    const secNow = Math.min(INITIAL_HYDRATION_SEC, elapsed + 15);
    await wakeUpPanelGridAndDismissPopups(easPage);
    const st = await inspectPanelHydrationState(easPage);

    log(
      'HYDRATE',
      `[${secNow}s/${INITIAL_HYDRATION_SEC}s] Rota: ${st.url} | Pares USDT: ${st.uniqueCoins} | Linhas DOM: ${st.rowCount} | Majors: ${st.majorsFound}/5 | WS frames: ${netStats.wsFrames} | Export AI: ${st.hasExport} | Botões: [${st.visibleBtns.slice(0, 8).join(' | ')}]`
    );

    if (!reloadedOnceAt45s && secNow >= 45 && !st.is404 && st.uniqueCoins === 0 && st.rowCount <= 2 && st.majorsFound === 0) {
      reloadedOnceAt45s = true;
      log('HYDRATE-KICK', '0 moedas aos 45s em /panel — dando 1 reload limpo em https://eassets.ai/panel com sessão autenticada...');
      await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      await sleep(5000);
      await wakeUpPanelGridAndDismissPopups(easPage);
    }
  }

  log('READY', 'Hidratação inicial concluída! Iniciando extração contínua de 50 moedas a cada 15s.');
}

/* =========================================================================
 * 5. EXTRAÇÃO CALIBRADA ({} EXPORT FOR AI -> ROWS/RAW -> 50 MOEDAS -> COPY)
 * ========================================================================= */
let debugSnapshotSent = false;
let asideLoggedOnce = false;

async function triggerPanelJsonModalAndCapture(easPage, netStats = null) {
  await easPage.evaluate(() => {
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
  });

  if (!easPage.url().toLowerCase().includes('/panel') || easPage.url().toLowerCase().includes('/en/panel')) {
    log('NAV-FIX', `Ajustando rota para ${EASSETS_PANEL_URL} (estava em ${easPage.url()})...`);
    await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
    await sleep(4000);
  }

  // Passo 1: Abrir o drawer "Export for AI" (ícone {} na barra superior direita)
  const step1Result = await easPage.evaluate(async () => {
    const fireClick = (el) => {
      if (!el) return;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.click();
    };

    const openAside = Array.from(document.querySelectorAll('aside, [role="dialog"]')).find(
      (a) => /copy to clipboard|export for ai/i.test(`${a.innerText || ''} ${a.innerHTML || ''}`)
    );
    if (openAside && openAside.querySelector('button[title="Copy to clipboard"]')) {
      return { opened: true, label: 'aside-already-open' };
    }

    const allBtns = Array.from(document.querySelectorAll('button[title="Export for AI"], button[data-slot="button"], button, [role="button"]'));
    const exportAiBtn =
      document.querySelector('button[title="Export for AI"]') ||
      allBtns.find((el) => /export\s*for\s*ai/i.test(`${el.title || ''} ${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`)) ||
      allBtns.find((el) => /lucide-braces|lucide-file-json|lucide-code/i.test(el.innerHTML || ''));

    if (!exportAiBtn) {
      const sample = allBtns
        .map((b) => (b.title || b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 16);
      return { opened: false, label: 'export-for-ai-not-found', url: window.location.href, sample };
    }

    fireClick(exportAiBtn);
    return { opened: true, label: exportAiBtn.title || 'Export for AI' };
  });

  if (step1Result.opened) {
    await sleep(650);

    // Passo 2 & 3: Selecionar modo (Rows / Raw), RE-LER o <aside> atualizado, selecionar 50 moedas e clicar Copy!
    const asideStatus = await easPage.evaluate(async ({ coinLimit, candlesLimit, jsonFormat }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const fireClick = (el) => {
        if (!el) return;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        el.click();
      };

      const setReactVal = (inp, val) => {
        if (!inp) return;
        const prev = inp.value;
        const proto = inp.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(inp, String(val));
        else inp.value = String(val);
        if (inp._valueTracker) {
          try { inp._valueTracker.setValue(prev); } catch (_) {}
        }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      };

      const findAside = () =>
        Array.from(document.querySelectorAll('aside, [role="dialog"]')).find(
          (a) => /copy|rows|export/i.test(`${a.innerText || ''} ${a.innerHTML || ''}`)
        ) ||
        document.querySelector('div:nth-of-type(2) > aside') ||
        document.body;

      let aside = findAside();
      let btns = Array.from(aside.querySelectorAll('button'));

      // 2A. Seleciona "Rows" (para compacted) ou "Full"/"Raw" (para raw)
      const wantRaw = jsonFormat === 'raw' || jsonFormat === 'full' || jsonFormat === 'completo';
      const modeBtn = wantRaw
        ? btns.find((b) => /^(raw|full|complete|candles)$/i.test((b.innerText || '').trim()))
        : (btns.find((b) => /^(rows|compacted|compact)$/i.test((b.innerText || '').trim())) ||
           aside.querySelector('div:nth-of-type(2) > div:nth-of-type(2) > button:nth-of-type(3)'));

      if (modeBtn) {
        fireClick(modeBtn);
        await wait(380);
      }

      // 2B. RE-QUERY após clicar em Rows (pois os botões/inputs de limite de moedas montam agora!)
      aside = findAside();
      btns = Array.from(aside.querySelectorAll('button'));

      // Se existir um toggle separado Compacted vs Raw além de Rows, seleciona também
      const fmtToggle = wantRaw
        ? btns.find((b) => /^raw$/i.test((b.innerText || '').trim()))
        : btns.find((b) => /^compacted$/i.test((b.innerText || '').trim()));
      if (fmtToggle && fmtToggle !== modeBtn) {
        fireClick(fmtToggle);
        await wait(240);
        btns = Array.from(findAside().querySelectorAll('button'));
      }

      // 2C. Seleciona 50 moedas (botão "50", select, input numérico ou combobox Radix)
      const limitStr = String(coinLimit);
      let limitSetBy = 'none';
      const limitBtn = btns.find((b) => {
        const t = (b.innerText || '').trim();
        return t === limitStr || new RegExp(`^${limitStr}\\s*(symbols|coins|rows|moedas)?$`, 'i').test(t);
      });

      if (limitBtn) {
        fireClick(limitBtn);
        limitSetBy = `button:${(limitBtn.innerText || '').trim()}`;
        await wait(280);
      } else {
        const selects = Array.from(aside.querySelectorAll('select'));
        const matchingSel = selects.find((s) => Array.from(s.options).some((o) => o.value === limitStr || o.text.includes(limitStr)));
        if (matchingSel) {
          const opt = Array.from(matchingSel.options).find((o) => o.value === limitStr || o.text.includes(limitStr));
          if (opt) {
            setReactVal(matchingSel, opt.value);
            limitSetBy = `select:${opt.value}`;
          }
          await wait(240);
        } else {
          const numInps = Array.from(aside.querySelectorAll('input[type="number"], input[type="range"], input[type="text"], input:not([type])'));
          if (numInps.length > 0) {
            setReactVal(numInps[0], coinLimit);
            limitSetBy = `input:${numInps[0].type || 'text'}`;
            await wait(240);
            if (wantRaw && candlesLimit > 1 && numInps[1]) {
              setReactVal(numInps[1], candlesLimit);
              await wait(200);
            }
          } else {
            // Caso seja um Radix Select Trigger (ex: botão mostrando "10" ou "25")
            const comboTrigger = btns.find((b) => /^(10|20|25|30|100)$/.test((b.innerText || '').trim()) || b.getAttribute('role') === 'combobox');
            if (comboTrigger) {
              fireClick(comboTrigger);
              await wait(300);
              const opt50 = Array.from(document.querySelectorAll('[role="option"], [data-slot="select-item"]'))
                .find((o) => (o.innerText || '').trim().startsWith(limitStr));
              if (opt50) {
                fireClick(opt50);
                limitSetBy = 'radix-option:50';
                await wait(260);
              }
            }
          }
        }
      }

      // 2D. Re-query final e clique em "Copy to clipboard"
      aside = findAside();
      btns = Array.from(aside.querySelectorAll('button'));
      const asideControls = btns
        .map((b) => `${(b.innerText || '').replace(/\s+/g, ' ').trim()}${b.title ? `(${b.title})` : ''}`)
        .filter(Boolean)
        .slice(0, 25);
      const asideInputs = Array.from(aside.querySelectorAll('input, select'))
        .map((i) => `${i.tagName.toLowerCase()}[type=${i.type || ''} val=${i.value || ''}]`);

      const copyBtn =
        aside.querySelector('button[title="Copy to clipboard"]') ||
        btns.find((b) => /copy\s*to\s*clipboard/i.test(b.title || '') || /^copy(\s+json)?$/i.test((b.innerText || '').trim())) ||
        aside.querySelector('div:nth-of-type(2) > div:nth-of-type(6) > button:nth-of-type(1)');

      if (!copyBtn) return { copied: false, limitSetBy, asideControls, asideInputs };
      fireClick(copyBtn);
      await wait(550);

      if ((!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) && navigator.clipboard?.readText) {
        try {
          const clipTxt = await navigator.clipboard.readText();
          if (clipTxt && clipTxt.length > 80 && /^[\[{]/.test(clipTxt.trim())) {
            window.__cloudCapturedJson = clipTxt;
            window.__cloudCaptureVia = 'CLIPBOARD_READ';
          }
        } catch (_) {}
      }

      if (!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) {
        const preEl = aside.querySelector('pre, code, textarea');
        const txt = preEl ? (preEl.value || preEl.textContent || '').trim() : '';
        if (txt.length > 80 && /^[\[{]/.test(txt)) {
          window.__cloudCapturedJson = txt;
          window.__cloudCaptureVia = 'AsidePreFallback';
        }
      }

      return { copied: true, limitSetBy, asideControls, asideInputs };
    }, {
      coinLimit: EASSETS_COIN_LIMIT,
      candlesLimit: EASSETS_CANDLES_LIMIT,
      jsonFormat: EASSETS_JSON_FORMAT
    });

    if (!asideLoggedOnce) {
      asideLoggedOnce = true;
      log('ASIDE-XRAY', `Limite(${EASSETS_COIN_LIMIT}) via=${asideStatus.limitSetBy} | Botões=[${(asideStatus.asideControls || []).join(' | ')}] | Inputs=[${(asideStatus.asideInputs || []).join(', ')}]`);
    }

    if (!asideStatus.copied) {
      log('WARN', 'Botão "Copy to clipboard" não apareceu dentro do drawer Export for AI.');
    }
  } else {
    log('WARN', `Botão "Export for AI" não encontrado em ${step1Result.url || easPage.url()} | Visíveis: [${(step1Result.sample || []).join(' | ')}]`);
    if (!debugSnapshotSent) {
      debugSnapshotSent = true;
      const bodyPreview = await easPage.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600)).catch(() => '');
      log('DEBUG-SCREEN', `Texto atual da tela: ${bodyPreview}`);
      await fbRequest('collector_debug', 'PUT', {
        ts: Date.now(),
        url: easPage.url(),
        buttons: step1Result.sample || [],
        bodyPreview
      });
    }
  }

  let captured = { raw: '', via: '' };
  for (let attempt = 0; attempt < 6; attempt++) {
    captured = await easPage.evaluate(() => ({
      raw: window.__cloudCapturedJson || '',
      via: window.__cloudCaptureVia || ''
    }));
    if (captured.raw && captured.raw.length > 80) break;
    await sleep(220);
  }

  if (!captured.raw || captured.raw.length < 80) {
    const apiFallback = await easPage.evaluate(() => window.__cloudLatestApiJson || '');
    if (apiFallback && apiFallback.length > 80) {
      captured = { raw: apiFallback, via: 'API-Intercept' };
    } else if (netStats?.latestNetworkJson && netStats.latestNetworkJson.length > 80) {
      captured = { raw: netStats.latestNetworkJson, via: 'CDP-Network-Sniffer' };
    }
  }

  if (!captured.raw || captured.raw.length < 80) {
    const domFallback = await easPage.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tbody tr, [role="row"]'));
      const coins = {};
      let count = 0;
      for (const r of rows) {
        const txt = (r.textContent || '').replace(/\s+/g, ' ').trim();
        const m = txt.match(/([A-Z0-9]{2,12}(?:USDT|USDC))/);
        if (!m) continue;
        const sym = m[1].toUpperCase();
        if (coins[sym]) continue;
        const nums = (r.innerText || '')
          .replace(/%/g, ' ')
          .split(/\s+/)
          .map((t) => parseFloat(t.replace(/,/g, '')))
          .filter((n) => Number.isFinite(n));
        if (nums.length >= 3 && nums[0] > 0) {
          coins[sym] = { price: nums[0], scrapedFromDom: true, rawNumbers: nums.slice(0, 12) };
          count++;
        }
      }
      return count > 0 ? JSON.stringify({ data: coins }) : '';
    });
    if (domFallback) {
      captured = { raw: domFallback, via: 'DOM-Table' };
    }
  }

  return captured;
}

/* =========================================================================
 * 6. PADRONIZAÇÃO DE 50 MOEDAS & GRAVAÇÃO NO FIREBASE
 * ========================================================================= */
async function publishStandardizedJsonToCloud(rawJson, viaLabel) {
  if (!rawJson || rawJson.length < 60) return false;

  let parsed = null;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    log('PARSE-ERR', `JSON inválido ignorado (${err.message})`);
    return false;
  }

  const container = (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data))
    ? parsed.data
    : (parsed?.coins && typeof parsed.coins === 'object' && !Array.isArray(parsed.coins)
      ? parsed.coins
      : (parsed?.symbols && typeof parsed.symbols === 'object' && !Array.isArray(parsed.symbols) ? parsed.symbols : parsed));

  if (!container || typeof container !== 'object') return false;

  const entries = Object.entries(container).filter(([k, v]) => {
    if (SKIP_META_KEYS.has(k.toLowerCase())) return false;
    return Boolean(normSym(k) && v && typeof v === 'object');
  });

  if (!entries.length) return false;

  const now = Date.now();
  const maxSeriesKeep = (EASSETS_JSON_FORMAT === 'raw' || EASSETS_JSON_FORMAT === 'full')
    ? Math.max(16, EASSETS_CANDLES_LIMIT)
    : 16;

  const stdCoins = {};
  const batchPatch = {};

  const addCoin = (rawKey, valObj) => {
    const sym = normSym(rawKey);
    if (!sym || stdCoins[sym]) return;
    const slimCoin = {};
    for (const [mk, mv] of Object.entries(valObj)) {
      slimCoin[mk] = Array.isArray(mv) ? mv.slice(-maxSeriesKeep) : mv;
    }
    stdCoins[sym] = slimCoin;
    batchPatch[sym] = { symbol: sym, ts: now, data: slimCoin };
  };

  const btcPair = entries.find(([k]) => normSym(k) === 'BTCUSDT');
  if (btcPair) addCoin(btcPair[0], btcPair[1]);

  for (const [k, v] of entries) {
    if (Object.keys(stdCoins).length >= EASSETS_COIN_LIMIT) break;
    addCoin(k, v);
  }

  const finalCount = Object.keys(stdCoins).length;
  if (finalCount === 0) return false;

  const stdPayload = {
    schema: 'encryptos.eassets.v1',
    source: `Cloud-${viaLabel || 'Panel'}`,
    format: EASSETS_JSON_FORMAT,
    limit: EASSETS_COIN_LIMIT,
    ts: now,
    updatedIso: new Date().toISOString(),
    coinCount: finalCount,
    manifest: parsed.manifest || undefined,
    coins: stdCoins,
    data: stdCoins
  };

  const [resLatest] = await Promise.all([
    fbRequest('standardized_latest', 'PUT', stdPayload),
    fbRequest('coins', 'PATCH', batchPatch)
  ]);

  if (resLatest) {
    const kb = (JSON.stringify(stdPayload).length / 1024).toFixed(1);
    log('CLOUD-OK', `☁️ ${finalCount} moedas (${EASSETS_JSON_FORMAT} · ${kb}KB · via ${viaLabel}) gravadas no Firebase!`);
    return true;
  }
  return false;
}

/* =========================================================================
 * 7. ABA DEDICADA AO TIMELINE SOB DEMANDA (SEM TOCAR NA ABA DO PAINEL!)
 * ========================================================================= */
async function harvestCoinTimelineInDedicatedTab(context, tlPageRef, rawSymbol) {
  const cleanSym = normSym(rawSymbol);
  const baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');
  log('TIMELINE', `Coletando Timeline 1m de ${cleanSym} em aba secundária isolada...`);

  try {
    if (!tlPageRef.page || tlPageRef.page.isClosed()) {
      tlPageRef.page = await context.newPage();
      await tlPageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await sleep(8000);
    }
    const page = tlPageRef.page;

    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button'));
      const tlBtn = btns.find((b) => /\btimeline\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-activity'));
      if (tlBtn) tlBtn.click();
    });
    await sleep(750);

    const selStatus = await page.evaluate((targetSym) => {
      const triggers = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'));
      const coinBtn = triggers.find((b) =>
        !/timeline/i.test(b.innerText || '') &&
        (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.textContent || '').trim()) || b.querySelector('.lucide-chevrons-up-down'))
      );
      if (!coinBtn) return { found: false, same: false };
      if ((coinBtn.textContent || '').trim().toUpperCase() === targetSym) return { found: true, same: true };
      coinBtn.click();
      return { found: true, same: false };
    }, cleanSym);

    if (selStatus.found && !selStatus.same) {
      await sleep(500);
      const inp = page.locator('input[data-slot="command-input"], input[cmdk-input], [role="dialog"] input').first();
      if (await inp.count()) {
        await inp.fill('');
        await sleep(80);
        await inp.fill(cleanSym);
        await sleep(600);
        const opt = page.locator('[data-slot="command-item"], [cmdk-item], [role="option"]')
          .filter({ hasText: new RegExp(`^${cleanSym}\\b|^${baseCoin}\\b`, 'i') })
          .first();
        if (await opt.count()) await opt.click();
        else await inp.press('Enter');
      }
    }

    await sleep(TIMELINE_WAIT_MS);

    const rows = await page.evaluate(async (dtPattern) => {
      const dtRe = new RegExp(dtPattern);
      const mapByTime = new Map();
      const parseShort = (str) => {
        if (!str) return NaN;
        const m = String(str).trim().replace(/,/g, '').replace(/%/g, '').match(/^([+−-]?\d+(?:\.\d+)?)\s*([kKmMbB])?$/);
        if (!m) return NaN;
        const n = parseFloat(m[1].replace('−', '-'));
        const u = (m[2] || '').toLowerCase();
        return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
      };

      const scan = () => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
        let n;
        while ((n = walker.nextNode())) {
          const v = n.nodeValue || '';
          if (v.length < 14 || v.length > 120) continue;
          const m = v.match(dtRe);
          if (!m) continue;
          const dtStr = m[1];
          const tsSec = Math.floor(new Date(dtStr.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
          if (!Number.isFinite(tsSec) || tsSec <= 0) continue;

          let rowEl = n.parentElement;
          let cur = rowEl;
          for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
            const par = cur.parentElement;
            if (!par || par === document.body) break;
            const dates = (par.innerText || '').match(/20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/g);
            if (dates && dates.length > 1) break;
            rowEl = par;
            cur = par;
          }

          const rowText = (rowEl.innerText || '').replace(/\s+/g, ' ').trim();
          const after = rowText.slice(rowText.indexOf(dtStr) + dtStr.length).trim();
          const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
          const chgPct = chgM ? parseFloat(chgM[1].replace('−', '-')) : 0;
          const tks = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').split(/\s+/).filter(Boolean);
          const nums = tks.map((tk) => ({ raw: tk, val: parseShort(tk) })).filter((x) => Number.isFinite(x.val));
          if (nums.length < 6 || nums[0].val <= 0) continue;

          const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
          const off = hasLvl ? 1 : 0;
          mapByTime.set(tsSec, {
            time: tsSec,
            dt: dtStr,
            price: nums[0].val,
            chgPct: Number.isFinite(chgPct) ? chgPct : 0,
            emaDir: /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0,
            trades: nums[1]?.val ?? 0,
            trdLvl: hasLvl ? nums[2].val : 0,
            trdMin: nums[2 + off]?.val ?? 0,
            tps: nums[3 + off]?.val ?? 0,
            rsi: nums[4 + off]?.val ?? 50,
            exp: nums[5 + off]?.val ?? 0,
            expBtc: nums[6 + off]?.val ?? 0,
            rangeLvl: 0
          });
        }
      };

      scan();
      const allDivs = Array.from(document.querySelectorAll('div, main, section'));
      let scroller = document.scrollingElement || document.documentElement;
      let maxDiff = 40;
      for (const d of allDivs) {
        const diff = d.scrollHeight - d.clientHeight;
        if (diff > maxDiff && /(auto|scroll|overlay)/.test(window.getComputedStyle(d).overflowY)) {
          maxDiff = diff;
          scroller = d;
        }
      }
      const top0 = scroller.scrollTop;
      for (let s = 0; s < 12; s++) {
        scroller.scrollTop += 320;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 240));
        scan();
      }
      scroller.scrollTop = top0;
      return Array.from(mapByTime.values()).sort((a, b) => a.time - b.time).slice(-240);
    }, DT_REGEX.source);

    if (Array.isArray(rows) && rows.length > 0) {
      const pack = {
        __timeline: true,
        symbol: cleanSym,
        count: rows.length,
        ts: Date.now(),
        updatedIso: new Date().toISOString(),
        source: 'CloudTimelineTab',
        rows
      };
      await fbRequest(`timelines/${cleanSym}`, 'PUT', pack);
      log('TL-OK', `⚡ Timeline ${cleanSym} (${rows.length}m) salvo no Firebase!`);
      return true;
    }
  } catch (err) {
    log('TL-ERR', `Falha no Timeline ${cleanSym}: ${err.message}`);
  }
  return false;
}

/* =========================================================================
 * 8. LOOP PRINCIPAL CONTÍNUO NA NUVEM
 * ========================================================================= */
async function main() {
  log('BOOT', `Iniciando Coletor eAssets Nuvem v4.7 | Hidratação: ${INITIAL_HYDRATION_SEC}s | Loop: ${PANEL_LOOP_MS / 1000}s | Moedas: ${EASSETS_COIN_LIMIT} (${EASSETS_JSON_FORMAT})`);

  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-blink-features=AutomationControlled',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--window-size=1920,1080'
  ];

  let browser;
  try {
    browser = await chromium.launch({ channel: 'chromium', headless: true, args: launchArgs });
    log('BOOT', 'Chromium completo (New Headless) iniciado com sucesso.');
  } catch (_) {
    browser = await chromium.launch({ headless: true, args: launchArgs });
    log('BOOT', 'Chromium padrão iniciado.');
  }

  const rawVer = browser.version() || '131.0.0.0';
  const majorVer = rawVer.split('.')[0] || '131';
  const cleanLinuxUa = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${rawVer} Safari/537.36`;

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    permissions: ['clipboard-read', 'clipboard-write'],
    userAgent: cleanLinuxUa,
    locale: 'en-US',
    extraHTTPHeaders: {
      'sec-ch-ua': `"Chromium";v="${majorVer}", "Not_A Brand";v="24", "Google Chrome";v="${majorVer}"`,
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Linux"'
    }
  });

  await attachEassetsCaptureHooks(context);

  const netStats = {
    inAuthPhase: false,
    wsOpened: 0,
    wsFrames: 0,
    apiJsonCount: 0,
    warnCount: 0,
    latestNetworkJson: ''
  };

  let easPage = await context.newPage();
  attachPageDiagnostics(easPage, netStats);
  const tlPageRef = { page: null };

  try {
    await fbRequest('collector_heartbeat', 'PUT', {
      status: 'HYDRATING_120S',
      version: '4.7',
      startedAt: Date.now(),
      coinLimit: EASSETS_COIN_LIMIT,
      format: EASSETS_JSON_FORMAT
    });

    await loginAndHydratePanelOnce(context, easPage, netStats);

    let lastPanelTick = 0;
    let cycleCount = 0;
    let lastHandledQueueId = '';
    let tlBusy = false;

    while (Date.now() < deadlineMs) {
      const now = Date.now();

      if (now - lastPanelTick >= PANEL_LOOP_MS) {
        lastPanelTick = now;
        cycleCount++;

        try {
          if (easPage.isClosed()) {
            log('WARN', 'Aba principal fechou; reabrindo...');
            easPage = await context.newPage();
            attachPageDiagnostics(easPage, netStats);
            await loginAndHydratePanelOnce(context, easPage, netStats);
          }

          const captured = await triggerPanelJsonModalAndCapture(easPage, netStats);
          const ok = await publishStandardizedJsonToCloud(captured.raw, captured.via || 'Panel-15s');

          await fbRequest('collector_heartbeat', 'PUT', {
            status: ok ? 'ONLINE_STREAMING' : 'WAITING_DATA',
            version: '4.7',
            cycle: cycleCount,
            wsFrames: netStats.wsFrames,
            lastCaptureVia: captured.via || 'none',
            ts: Date.now(),
            intervalSec: PANEL_LOOP_MS / 1000,
            coinLimit: EASSETS_COIN_LIMIT,
            format: EASSETS_JSON_FORMAT
          });
        } catch (loopErr) {
          log('LOOP-ERR', `Erro no ciclo #${cycleCount}: ${loopErr.message}`);
        }
      }

      if (!tlBusy) {
        const q = await fbRequest('remote_queue', 'GET');
        if (
          q &&
          q.symbol &&
          q.status === 'PENDING' &&
          q.id !== lastHandledQueueId &&
          Date.now() - Number(q.ts || 0) < 120000
        ) {
          lastHandledQueueId = q.id;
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

    log('DONE', `Turno de ${MAX_RUN_MINUTES} min concluído (${cycleCount} extrações enviadas).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[FATAL]', err.message || err);
  process.exit(1);
});

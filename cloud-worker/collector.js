/**
 * ENCRYPTOS CLOUD COLLECTOR v4.2 — cloud-worker/collector.js
 * 100% Íntegro | Utilitários + Hooks + Login React Real + Espera 120s + Export for AI (50 moedas)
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
const EASSETS_HOME_URL = 'https://eassets.ai/';
const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
const EASSETS_LOGIN_URL = 'https://eassets.ai/login';

const SKIP_META_KEYS = new Set([
  'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope',
  'symbols', 'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount'
]);

const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

/* =========================================================================
 * 2. UTILITÁRIOS RESTAURADOS (log, sleep, normSym, fbRequest)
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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const opts = {
      method,
      headers: { Accept: 'application/json' },
      signal: controller.signal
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
  } finally {
    clearTimeout(timeout);
  }
}

/* =========================================================================
 * 3. HOOKS DE INTERCEPTAÇÃO NA PÁGINA (CLIPBOARD + BLOB + JSON.PARSE)
 * ========================================================================= */
async function attachEassetsCaptureHooks(context) {
  await context.addInitScript(() => {
    if (window.__eqCloudHooksReady) return;
    window.__eqCloudHooksReady = true;
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
    window.__cloudLatestApiJson = '';

    const looksLikePanelJson = (txt) => {
      if (typeof txt !== 'string' || txt.length < 120) return false;
      const head = txt.slice(0, 12000);
      return /^[\[{]/.test(txt.trim()) && (
        head.includes('USDT') ||
        head.includes('"trades_second') ||
        head.includes('"exp_btc') ||
        head.includes('"oi_trend') ||
        head.includes('"range_level')
      );
    };

    const record = (txt, via) => {
      if (!looksLikePanelJson(txt)) return;
      window.__cloudCapturedJson = txt;
      window.__cloudCaptureVia = via;
      window.__cloudLatestApiJson = txt;
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async function (t) {
        record(t, 'CLIPBOARD_API');
        return origWrite(t).catch(() => undefined);
      };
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

/* =========================================================================
 * 4. LOGIN REACT REAL + ESPERA DE 120s EM /PANEL NA 1ª ABERTURA
 * ========================================================================= */
async function loginAndHydratePanelOnce(context, easPage) {
  if (EASSETS_COOKIES_JSON) {
    try {
      const cookies = JSON.parse(EASSETS_COOKIES_JSON);
      if (Array.isArray(cookies) && cookies.length) {
        await context.addCookies(cookies);
        log('AUTH', `Cookies restaurados (${cookies.length} itens).`);
      }
    } catch (_) {
      log('WARN', 'EASSETS_COOKIES_JSON inválido; usando login via e-mail e senha.');
    }
  }

  log('NAV', `Acessando ${EASSETS_HOME_URL}...`);
  await easPage.goto(EASSETS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(3000);

  const isLoggedInPanel = async () => {
    const u = easPage.url().toLowerCase();
    const hasPwd = (await easPage.locator('input[type="password"]').count().catch(() => 0)) > 0;
    if (hasPwd || u.includes('/login') || u.includes('/signin')) return false;
    const hasExportOrTable = await easPage.evaluate(() => {
      const txt = document.body?.innerText || '';
      const hasExport = Array.from(document.querySelectorAll('button')).some((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.innerText || ''}`));
      return hasExport || /\bBTCUSDT\b/.test(txt);
    }).catch(() => false);
    return u.includes('/panel') && hasExportOrTable;
  };

  if (!(await isLoggedInPanel())) {
    if (!EASSETS_EMAIL || !EASSETS_PASSWORD) {
      log('ERR', 'Secrets EASSETS_EMAIL e EASSETS_PASSWORD vazios no GitHub!');
    } else {
      log('AUTH', `Abrindo tela de login para ${EASSETS_EMAIL.slice(0, 3)}***...`);

      const homeLoginBtn = easPage.locator('a[href*="login"], a[href*="signin"], button:has-text("Login"), button:has-text("Sign in"), button:has-text("Entrar"), a:has-text("Login"), a:has-text("Sign in")').first();
      if (await homeLoginBtn.count()) {
        await homeLoginBtn.click().catch(() => {});
        await sleep(3000);
      }

      if ((await easPage.locator('input[type="password"]').count().catch(() => 0)) === 0) {
        await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
        await sleep(3500);
      }

      const passLoc = easPage.locator('input[type="password"]').first();
      await passLoc.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});

      const emailLoc = easPage.locator('input[type="email"], input[name*="email" i], input[autocomplete="email"], input[placeholder*="email" i], input[type="text"]').first();

      if ((await emailLoc.count()) > 0 && (await passLoc.count()) > 0) {
        await emailLoc.click();
        await emailLoc.fill('');
        await emailLoc.pressSequentially(EASSETS_EMAIL, { delay: 35 });
        await sleep(300);

        await passLoc.click();
        await passLoc.fill('');
        await passLoc.pressSequentially(EASSETS_PASSWORD, { delay: 35 });
        await sleep(400);

        const submitBtn = easPage.locator('button[type="submit"], form button, button:has-text("Sign in"), button:has-text("Login"), button:has-text("Entrar"), button:has-text("Continue")').first();
        if (await submitBtn.count()) {
          await submitBtn.click();
        } else {
          await passLoc.press('Enter');
        }

        for (let w = 0; w < 25; w++) {
          await sleep(1000);
          const curUrl = easPage.url().toLowerCase();
          const pwdStillThere = (await easPage.locator('input[type="password"]').count().catch(() => 0)) > 0;
          if (!pwdStillThere && !curUrl.includes('/login') && !curUrl.includes('/signin')) {
            log('AUTH', `Login aprovado! Redirecionado para: ${easPage.url()}`);
            break;
          }
        }
      } else {
        const pageTitle = await easPage.title().catch(() => '');
        log('AUTH-ERR', `Formulário de login não apareceu (URL: ${easPage.url()} | Título: ${pageTitle}).`);
      }

      if (!easPage.url().toLowerCase().includes('/panel')) {
        log('NAV', `Entrando em ${EASSETS_PANEL_URL}...`);
        await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(3000);
      }
    }
  }

  log('HYDRATE', `Login concluído (${easPage.url()}). Aguardando ${INITIAL_HYDRATION_SEC}s para carregar todas as moedas antes do Export...`);

  for (let elapsed = 0; elapsed < INITIAL_HYDRATION_SEC; elapsed += 15) {
    await sleep(15000);
    const secNow = Math.min(INITIAL_HYDRATION_SEC, elapsed + 15);
    const st = await easPage.evaluate(() => {
      const txt = document.body?.innerText || '';
      const matches = txt.match(/\b[A-Z0-9]{2,14}USDT\b/g);
      const uniqueCoins = matches ? new Set(matches).size : 0;
      const hasExport = Array.from(document.querySelectorAll('button')).some((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.innerText || ''}`));
      return { uniqueCoins, hasExport, url: window.location.pathname };
    }).catch(() => ({ uniqueCoins: 0, hasExport: false, url: '' }));

    log('HYDRATE', `[${secNow}s/${INITIAL_HYDRATION_SEC}s] Rota: ${st.url} | Moedas carregadas: ${st.uniqueCoins} | Botão Export AI: ${st.hasExport}`);
  }

  log('READY', 'Espera inicial concluída! Iniciando coleta contínua no Export for AI.');
}

/* =========================================================================
 * 5. LOCALIZAÇÃO EXATA DO BOTÃO DE COLETA (CALIBRADO PELO TREINO v12.0)
 * ========================================================================= */
async function triggerPanelJsonModalAndCapture(easPage) {
  await easPage.evaluate(() => {
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
  });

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

    const openAside = Array.from(document.querySelectorAll('aside')).find(
      (a) => a.offsetParent !== null && /export|rows|copy|clipboard/i.test(a.innerText || '')
    );
    if (openAside) return { opened: true, label: 'aside-already-open' };

    const allBtns = Array.from(document.querySelectorAll('button[data-slot="button"], button'))
      .filter((el) => el.offsetParent !== null);

    const exportAiBtn =
      allBtns.find((el) => /export\s*for\s*ai/i.test(`${el.title || ''} ${el.innerText || ''}`)) ||
      allBtns.find((el) => el.getAttribute('data-slot') === 'button' && /\bai\b|export|json/i.test(`${el.title || ''} ${el.innerText || ''}`));

    if (!exportAiBtn) return { opened: false, label: 'export-for-ai-not-found' };
    fireClick(exportAiBtn);
    return { opened: true, label: 'Export for AI' };
  });

  if (step1Result.opened) {
    await sleep(600);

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
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(inp, String(val));
        else inp.value = String(val);
        if (inp._valueTracker) {
          try { inp._valueTracker.setValue(prev); } catch (_) {}
        }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      };

      const aside =
        Array.from(document.querySelectorAll('aside')).find((a) => a.offsetParent !== null && /copy|rows|export/i.test(a.innerText || '')) ||
        document.querySelector('div:nth-of-type(2) > aside') ||
        document.body;

      const asideBtns = Array.from(aside.querySelectorAll('button')).filter((b) => b.offsetParent !== null);

      const wantRaw = jsonFormat === 'raw' || jsonFormat === 'full' || jsonFormat === 'completo';
      const modeBtn = wantRaw
        ? asideBtns.find((b) => /^(raw|full|complete)$/i.test((b.innerText || '').trim()))
        : (asideBtns.find((b) => /^rows$/i.test((b.innerText || '').trim())) ||
           aside.querySelector('div:nth-of-type(2) > div:nth-of-type(2) > button:nth-of-type(3)'));

      if (modeBtn) {
        fireClick(modeBtn);
        await wait(250);
      }

      const limitStr = String(coinLimit);
      const coin50Btn = asideBtns.find((b) => (b.innerText || '').trim() === limitStr);
      if (coin50Btn) {
        fireClick(coin50Btn);
        await wait(220);
      } else {
        const numInps = Array.from(aside.querySelectorAll('input[type="number"], input[type="text"], input:not([type])'));
        if (numInps.length > 0) {
          setReactVal(numInps[0], coinLimit);
          await wait(200);
          if (wantRaw && candlesLimit > 1 && numInps[1]) {
            setReactVal(numInps[1], candlesLimit);
            await wait(200);
          }
        }
      }

      const copyBtn =
        aside.querySelector('button[title="Copy to clipboard"]') ||
        asideBtns.find((b) => /copy\s*to\s*clipboard/i.test(b.title || '') || /^copy$/i.test((b.innerText || '').trim())) ||
        aside.querySelector('div:nth-of-type(2) > div:nth-of-type(6) > button:nth-of-type(1)');

      if (!copyBtn) return { copied: false };
      fireClick(copyBtn);
      await wait(450);

      if (!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) {
        const preEl = aside.querySelector('pre, code, textarea');
        const txt = preEl ? (preEl.value || preEl.textContent || '').trim() : '';
        if (txt.length > 80 && /^[\[{]/.test(txt)) {
          window.__cloudCapturedJson = txt;
          window.__cloudCaptureVia = 'AsidePreFallback';
        }
      }

      return { copied: true };
    }, {
      coinLimit: EASSETS_COIN_LIMIT,
      candlesLimit: EASSETS_CANDLES_LIMIT,
      jsonFormat: EASSETS_JSON_FORMAT
    });

    if (!asideStatus.copied) {
      log('WARN', 'Botão "Copy to clipboard" não apareceu dentro do <aside>.');
    }
  } else {
    log('WARN', 'Botão "Export for AI" ainda não visível na tela.');
  }

  let captured = { raw: '', via: '' };
  for (let attempt = 0; attempt < 6; attempt++) {
    captured = await easPage.evaluate(() => ({
      raw: window.__cloudCapturedJson || '',
      via: window.__cloudCaptureVia || ''
    }));
    if (captured.raw && captured.raw.length > 80) break;
    await sleep(200);
  }

  if (!captured.raw || captured.raw.length < 80) {
    const apiFallback = await easPage.evaluate(() => window.__cloudLatestApiJson || '');
    if (apiFallback && apiFallback.length > 80) {
      captured = { raw: apiFallback, via: 'API-Intercept' };
    }
  }

  if (!captured.raw || captured.raw.length < 80) {
    const domFallback = await easPage.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      const coins = {};
      let count = 0;
      for (const r of rows) {
        const txt = (r.innerText || '').replace(/\s+/g, ' ').trim();
        const m = txt.match(/\b([A-Z0-9]{2,14}(?:USDT|USDC))\b/);
        if (!m) continue;
        const sym = m[1].toUpperCase();
        if (coins[sym]) continue;
        const nums = txt.slice(txt.indexOf(m[1]) + m[1].length)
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
  if (!cleanSym) {
    log('TL-WARN', `Símbolo inválido ignorado: ${rawSymbol}`);
    return false;
  }
  const baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');
  log('TIMELINE', `Coletando Timeline 1m de ${cleanSym} em aba secundária isolada...`);

  try {
    if (!tlPageRef.page || tlPageRef.page.isClosed()) {
      tlPageRef.page = await context.newPage();
      await tlPageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(8000);
    }
    const page = tlPageRef.page;

    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button'));
      const tlBtn = btns.find((b) => /\btimeline\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-activity'));
      if (tlBtn && tlBtn.getAttribute('data-state') === 'closed') tlBtn.click();
    });
    await sleep(700);

    const selStatus = await page.evaluate((targetSym) => {
      const triggers = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'));
      const coinBtn = triggers.find((b) =>
        !/timeline/i.test(b.innerText || '') &&
        (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-chevrons-up-down'))
      );
      if (!coinBtn) return { found: false, same: false };
      if ((coinBtn.innerText || '').trim().toUpperCase() === targetSym) return { found: true, same: true };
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
  log('BOOT', `Iniciando Coletor eAssets Nuvem v4.2 | Espera 1ª Carga: ${INITIAL_HYDRATION_SEC}s | Loop: ${PANEL_LOOP_MS / 1000}s | Moedas: ${EASSETS_COIN_LIMIT} (${EASSETS_JSON_FORMAT})`);

  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  });

  await attachEassetsCaptureHooks(context);

  const easPage = await context.newPage();
  const tlPageRef = { page: null };

  try {
    await fbRequest('collector_heartbeat', 'PUT', {
      status: 'HYDRATING_120S',
      startedAt: Date.now(),
      coinLimit: EASSETS_COIN_LIMIT,
      format: EASSETS_JSON_FORMAT
    });

    await loginAndHydratePanelOnce(context, easPage);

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
            // Page fechada não pode ser reutilizada; crie uma nova página no contexto.
            const replacementPage = await context.newPage();
            await loginAndHydratePanelOnce(context, replacementPage);
          }

          const captured = await triggerPanelJsonModalAndCapture(easPage);
          const ok = await publishStandardizedJsonToCloud(captured.raw, captured.via || 'Panel-15s');

          await fbRequest('collector_heartbeat', 'PUT', {
            status: ok ? 'ONLINE_STREAMING' : 'WAITING_DATA',
            cycle: cycleCount,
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
            .catch((err) => log('QUEUE-ERR', err.message))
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
  console.error('[FATAL]', err);
  process.exit(1);
});

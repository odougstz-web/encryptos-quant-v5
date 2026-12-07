/**
 * ENCRYPTOS CLOUD COLLECTOR v4.2 — cloud-worker/collector.js
 * Utilitários, captura do Export for AI, login, hidratação e publicação Firebase.
 */
'use strict';

const { chromium } = require('playwright');

const FIREBASE_DB_URL = String(process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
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
const EASSETS_LOGIN_URL = 'https://eassets.ai/en/login';
const SKIP_META_KEYS = new Set(['manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols', 'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount']);
const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;
let debugSnapshotSent = false;

function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [${tag}] ${msg}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const opts = { method, headers: { Accept: 'application/json' }, signal: controller.signal };
    if (bodyObj !== null && method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(bodyObj);
    }
    const res = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQ}`, opts);
    if (!res.ok) {
      log('FB-WARN', `HTTP ${res.status} em ${cleanPath}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    log('FB-ERR', `${cleanPath}: ${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function attachEassetsCaptureHooks(context) {
  await context.addInitScript(() => {
    if (window.__eqCloudHooksReady) return;
    window.__eqCloudHooksReady = true;
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
    window.__cloudLatestApiJson = '';

    const looksLikePanelJson = (txt) => {
      if (typeof txt !== 'string' || txt.length < 120 || !/^[\[{]/.test(txt.trim())) return false;
      const head = txt.slice(0, 12000);
      return head.includes('USDT') || head.includes('"trades_second') || head.includes('"exp_btc') || head.includes('"oi_trend') || head.includes('"range_level');
    };
    const record = (txt, via) => {
      if (!looksLikePanelJson(txt)) return;
      window.__cloudCapturedJson = txt;
      window.__cloudCaptureVia = via;
      window.__cloudLatestApiJson = txt;
    };

    try {
      if (navigator.clipboard?.writeText) {
        const original = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async (text) => {
          record(text, 'CLIPBOARD_API');
          return original(text).catch(() => undefined);
        };
      }
    } catch (_) {}
    try {
      const originalExec = document.execCommand?.bind(document);
      if (originalExec) document.execCommand = function (cmd, showUI, value) {
        if (String(cmd).toLowerCase() === 'copy') {
          const active = document.activeElement;
          record((active && (active.value || active.textContent)) || window.getSelection?.().toString() || '', 'EXEC_COPY');
        }
        return originalExec(cmd, showUI, value);
      };
    } catch (_) {}
    try {
      const OriginalBlob = window.Blob;
      window.Blob = function (parts, opts) {
        const blob = new OriginalBlob(parts, opts);
        try {
          if (Array.isArray(parts) && blob.size > 120 && blob.size < 25000000) {
            record(parts.map((part) => typeof part === 'string' ? part : '').join(''), 'BLOB_EXPORT');
          }
        } catch (_) {}
        return blob;
      };
      window.Blob.prototype = OriginalBlob.prototype;
    } catch (_) {}
    const originalParse = JSON.parse;
    JSON.parse = function (text, reviver) {
      const result = originalParse.call(this, text, reviver);
      if (typeof text === 'string' && text.length > 300 && text.length < 25000000 && looksLikePanelJson(text)) {
        window.__cloudLatestApiJson = text;
      }
      return result;
    };
  });
}

async function loginAndHydratePanelOnce(context, page) {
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
  await page.goto(EASSETS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(3000);

  const isLoggedInPanel = async () => {
    const url = page.url().toLowerCase();
    const hasPassword = (await page.locator('input[type="password"]').count().catch(() => 0)) > 0;
    if (hasPassword || url.includes('/login') || url.includes('/signin')) return false;
    const panelReady = await page.evaluate(() => {
      const text = document.body?.innerText || '';
      const hasExport = Array.from(document.querySelectorAll('button,[role="button"]')).some((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.innerText || ''}`));
      return hasExport || /\bBTCUSDT\b/.test(text);
    }).catch(() => false);
    return url.includes('/panel') && panelReady;
  };

  if (!(await isLoggedInPanel())) {
    if (!EASSETS_EMAIL || !EASSETS_PASSWORD) {
      log('ERR', 'Secrets EASSETS_EMAIL e EASSETS_PASSWORD vazios no GitHub!');
    } else {
      log('AUTH', `Abrindo tela de login para ${EASSETS_EMAIL.slice(0, 3)}***...`);
      const loginLink = page.locator('a[href*="login"], a[href*="signin"], button:has-text("Login"), button:has-text("Sign in"), button:has-text("Entrar"), a:has-text("Login"), a:has-text("Sign in")').first();
      if (await loginLink.count()) {
        await loginLink.click().catch(() => {});
        await sleep(3000);
      }
      if ((await page.locator('input[type="password"]').count().catch(() => 0)) === 0) {
        await page.goto(EASSETS_LOGIN_URL, { waitUntil: 'networkidle', timeout: 45000 }).catch((err) => log('AUTH-NAV-WARN', `Navegação para login: ${err.message}`));
        await sleep(3500);
      }
      const pass = page.locator('input[type="password"]').first();
      await pass.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {});
      const email = page.locator('input[type="email"], input[name*="email" i], input[autocomplete="email"], input[placeholder*="email" i], input[type="text"]').first();
      if (await email.count() && await pass.count()) {
        await email.click();
        await email.fill('');
        await email.pressSequentially(EASSETS_EMAIL, { delay: 40 });
        await sleep(300);
        await pass.click();
        await pass.fill('');
        await pass.pressSequentially(EASSETS_PASSWORD, { delay: 40 });
        await sleep(500);
        const submit = page.locator('form button[type="submit"], form button, button:has-text("Sign in"), button:has-text("Login"), button:has-text("Continue")').last();
        if (await submit.count()) await submit.click();
        else await pass.press('Enter');
        let loggedIn = false;
        for (let i = 0; i < 30; i++) {
          await sleep(1000);
          const url = page.url().toLowerCase();
          const passwordStillThere = (await page.locator('input[type="password"]').count().catch(() => 0)) > 0;
          if (!passwordStillThere && !url.includes('/login') && !url.includes('/signin')) {
            log('AUTH', `Login aprovado! Redirecionado para: ${page.url()}`);
            loggedIn = true;
            break;
          }
        }
        if (!loggedIn) {
          const notice = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 350)).catch(() => '');
          log('AUTH-WARN', `Ainda em ${page.url()} após enviar credenciais. Tela: ${notice}`);
        }
      } else {
        const title = await page.title().catch(() => '');
        const preview = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 350)).catch(() => '');
        log('AUTH-ERR', `Campos de e-mail/senha não encontrados (URL: ${page.url()} | Título: ${title} | Tela: ${preview}).`);
      }
      if (!page.url().toLowerCase().includes('/panel')) {
        log('NAV', `Entrando em ${EASSETS_PANEL_URL}...`);
        await page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await sleep(4000);
      }
    }
  }

  log('HYDRATE', `Login concluído (${page.url()}). Aguardando ${INITIAL_HYDRATION_SEC}s para carregar as moedas antes do Export...`);
  for (let elapsed = 0; elapsed < INITIAL_HYDRATION_SEC; elapsed += 15) {
    await sleep(15000);
    const sec = Math.min(INITIAL_HYDRATION_SEC, elapsed + 15);
    const state = await page.evaluate(() => {
      const text = document.body?.innerText || '';
      const matches = text.match(/\b[A-Z0-9]{2,14}USDT\b/g);
      const buttons = Array.from(document.querySelectorAll('button,[role="button"]'));
      const hasExport = buttons.some((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.innerText || ''}`));
      const visibleBtns = buttons.map((b) => (b.title || b.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 12);
      return { coins: matches ? new Set(matches).size : 0, hasExport, url: location.pathname, title: document.title, visibleBtns };
    }).catch(() => ({ coins: 0, hasExport: false, url: '', title: '', visibleBtns: [] }));
    log('HYDRATE', `[${sec}s/${INITIAL_HYDRATION_SEC}s] Rota: ${state.url} | Título: ${state.title} | Moedas: ${state.coins} | Export AI: ${state.hasExport} | Botões: [${state.visibleBtns.join(' | ')}]`);
  }
  log('READY', 'Espera inicial concluída; iniciando coleta contínua.');
}

async function triggerPanelJsonModalAndCapture(page) {
  await page.evaluate(() => {
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
  });
  if (!page.url().toLowerCase().includes('/panel')) {
    log('NAV-FIX', `Fora de /panel (${page.url()}), redirecionando...`);
    await page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
    await sleep(5000);
  }

  const step = await page.evaluate(() => {
    const fireClick = (el) => {
      if (!el) return;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.click();
    };
    if (Array.from(document.querySelectorAll('aside')).some((a) => /export|rows|copy|clipboard/i.test(a.innerText || ''))) return { opened: true, label: 'aside-already-open' };
    const buttons = Array.from(document.querySelectorAll('button[data-slot="button"],button,[role="button"]'));
    const exportBtn = buttons.find((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.innerText || ''}`)) ||
      buttons.find((b) => b.getAttribute('data-slot') === 'button' && /\bai\b|export|json/i.test(`${b.title || ''} ${b.innerText || ''}`));
    if (!exportBtn) return {
      opened: false, url: location.href,
      sample: buttons.map((b) => (b.title || b.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 15)
    };
    fireClick(exportBtn);
    return { opened: true, label: 'Export for AI' };
  });

  if (step.opened) {
    await sleep(600);
    const status = await page.evaluate(async ({ coinLimit, candlesLimit, jsonFormat }) => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const click = (el) => {
        if (!el) return;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        el.click();
      };
      const aside = Array.from(document.querySelectorAll('aside')).find((a) => a.offsetParent !== null && /copy|rows|export/i.test(a.innerText || '')) ||
        document.querySelector('div:nth-of-type(2) > aside') || document.body;
      const buttons = Array.from(aside.querySelectorAll('button')).filter((b) => b.offsetParent !== null);
      const raw = ['raw', 'full', 'completo'].includes(jsonFormat);
      const mode = raw ? buttons.find((b) => /^(raw|full|complete)$/i.test((b.innerText || '').trim())) :
        (buttons.find((b) => /^rows$/i.test((b.innerText || '').trim())) || aside.querySelector('div:nth-of-type(2) > div:nth-of-type(2) > button:nth-of-type(3)'));
      if (mode) { click(mode); await wait(250); }
      const limitButton = buttons.find((b) => (b.innerText || '').trim() === String(coinLimit));
      if (limitButton) { click(limitButton); await wait(220); }
      else {
        const inputs = Array.from(aside.querySelectorAll('input[type="number"],input[type="text"],input:not([type])'));
        const setValue = (input, value) => {
          const previous = input.value;
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          if (setter) setter.call(input, String(value)); else input.value = String(value);
          try { input._valueTracker?.setValue(previous); } catch (_) {}
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        if (inputs[0]) { setValue(inputs[0], coinLimit); await wait(200); }
        if (raw && candlesLimit > 1 && inputs[1]) { setValue(inputs[1], candlesLimit); await wait(200); }
      }
      const copy = aside.querySelector('button[title="Copy to clipboard"]') ||
        buttons.find((b) => /copy\s*to\s*clipboard/i.test(b.title || '') || /^copy$/i.test((b.innerText || '').trim())) ||
        aside.querySelector('div:nth-of-type(2) > div:nth-of-type(6) > button:nth-of-type(1)');
      if (!copy) return { copied: false };
      click(copy);
      await wait(450);
      if (!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) {
        const pre = aside.querySelector('pre,code,textarea');
        const text = pre ? (pre.value || pre.textContent || '').trim() : '';
        if (text.length > 80 && /^[\[{]/.test(text)) {
          window.__cloudCapturedJson = text;
          window.__cloudCaptureVia = 'AsidePreFallback';
        }
      }
      return { copied: true };
    }, { coinLimit: EASSETS_COIN_LIMIT, candlesLimit: EASSETS_CANDLES_LIMIT, jsonFormat: EASSETS_JSON_FORMAT });
    if (!status.copied) log('WARN', 'Botão Copy to clipboard não apareceu no painel.');
  } else {
    log('WARN', `Export for AI não encontrado em ${step.url || page.url()} | Botões: [${(step.sample || []).join(' | ')}]`);
    if (!debugSnapshotSent) {
      debugSnapshotSent = true;
      const bodyPreview = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600)).catch(() => '');
      log('DEBUG-SCREEN', `Texto atual da tela: ${bodyPreview}`);
      await fbRequest('collector_debug', 'PUT', { ts: Date.now(), url: page.url(), buttons: step.sample || [], bodyPreview });
    }
  }

  let captured = { raw: '', via: '' };
  for (let attempt = 0; attempt < 6; attempt++) {
    captured = await page.evaluate(() => ({ raw: window.__cloudCapturedJson || '', via: window.__cloudCaptureVia || '' }));
    if (captured.raw.length > 80) break;
    await sleep(200);
  }
  if (captured.raw.length < 80) {
    const api = await page.evaluate(() => window.__cloudLatestApiJson || '');
    if (api.length > 80) captured = { raw: api, via: 'API-Intercept' };
  }
  if (captured.raw.length < 80) {
    const dom = await page.evaluate(() => {
      const coins = {};
      for (const row of document.querySelectorAll('tr,[role="row"]')) {
        const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
        const match = text.match(/\b([A-Z0-9]{2,14}(?:USDT|USDC))\b/);
        if (!match || coins[match[1].toUpperCase()]) continue;
        const nums = text.slice(text.indexOf(match[1]) + match[1].length).replace(/%/g, ' ').split(/\s+/)
          .map((x) => parseFloat(x.replace(/,/g, ''))).filter(Number.isFinite);
        if (nums.length >= 3 && nums[0] > 0) coins[match[1].toUpperCase()] = { price: nums[0], scrapedFromDom: true, rawNumbers: nums.slice(0, 12) };
      }
      return Object.keys(coins).length ? JSON.stringify({ data: coins }) : '';
    });
    if (dom) captured = { raw: dom, via: 'DOM-Table' };
  }
  return captured;
}

async function publishStandardizedJsonToCloud(rawJson, viaLabel) {
  if (!rawJson || rawJson.length < 60) return false;
  let parsed;
  try { parsed = JSON.parse(rawJson); }
  catch (err) { log('PARSE-ERR', `JSON inválido ignorado (${err.message})`); return false; }
  const container = parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data :
    parsed?.coins && typeof parsed.coins === 'object' && !Array.isArray(parsed.coins) ? parsed.coins :
      parsed?.symbols && typeof parsed.symbols === 'object' && !Array.isArray(parsed.symbols) ? parsed.symbols : parsed;
  if (!container || typeof container !== 'object') return false;
  const entries = Object.entries(container).filter(([key, value]) => !SKIP_META_KEYS.has(key.toLowerCase()) && normSym(key) && value && typeof value === 'object');
  if (!entries.length) return false;

  const now = Date.now();
  const maxSeries = ['raw', 'full'].includes(EASSETS_JSON_FORMAT) ? Math.max(16, EASSETS_CANDLES_LIMIT) : 16;
  const coins = {};
  const patch = {};
  const add = (key, value) => {
    const symbol = normSym(key);
    if (!symbol || coins[symbol]) return;
    const data = Object.fromEntries(Object.entries(value).map(([field, item]) => [field, Array.isArray(item) ? item.slice(-maxSeries) : item]));
    coins[symbol] = data;
    patch[symbol] = { symbol, ts: now, data };
  };
  const btc = entries.find(([key]) => normSym(key) === 'BTCUSDT');
  if (btc) add(btc[0], btc[1]);
  for (const [key, value] of entries) {
    if (Object.keys(coins).length >= EASSETS_COIN_LIMIT) break;
    add(key, value);
  }
  const count = Object.keys(coins).length;
  if (!count) return false;
  const payload = {
    schema: 'encryptos.eassets.v1', source: `Cloud-${viaLabel || 'Panel'}`, format: EASSETS_JSON_FORMAT,
    limit: EASSETS_COIN_LIMIT, ts: now, updatedIso: new Date().toISOString(), coinCount: count,
    manifest: parsed.manifest || undefined, coins, data: coins
  };
  const [latest] = await Promise.all([
    fbRequest('standardized_latest', 'PUT', payload),
    fbRequest('coins', 'PATCH', patch)
  ]);
  if (!latest) return false;
  log('CLOUD-OK', `☁️ ${count} moedas (${EASSETS_JSON_FORMAT} · ${(JSON.stringify(payload).length / 1024).toFixed(1)}KB · via ${viaLabel}) gravadas no Firebase!`);
  return true;
}

async function harvestCoinTimelineInDedicatedTab(context, pageRef, rawSymbol) {
  const symbol = normSym(rawSymbol);
  if (!symbol) { log('TL-WARN', `Símbolo inválido ignorado: ${rawSymbol}`); return false; }
  const base = symbol.replace(/(USDT|USDC)$/, '');
  log('TIMELINE', `Coletando Timeline 1m de ${symbol} em aba secundária...`);
  try {
    if (!pageRef.page || pageRef.page.isClosed()) {
      pageRef.page = await context.newPage();
      await pageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(8000);
    }
    const page = pageRef.page;
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"],button'))
        .find((b) => /\btimeline\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-activity'));
      if (btn && btn.getAttribute('data-state') === 'closed') btn.click();
    });
    await sleep(700);
    const selection = await page.evaluate((target) => {
      const triggers = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"],button[aria-haspopup="dialog"]'));
      const btn = triggers.find((b) => !/timeline/i.test(b.innerText || '') && (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-chevrons-up-down')));
      if (!btn) return { found: false, same: false };
      if ((btn.innerText || '').trim().toUpperCase() === target) return { found: true, same: true };
      btn.click(); return { found: true, same: false };
    }, symbol);
    if (selection.found && !selection.same) {
      await sleep(500);
      const input = page.locator('input[data-slot="command-input"],input[cmdk-input],[role="dialog"] input').first();
      if (await input.count()) {
        await input.fill(''); await input.fill(symbol); await sleep(600);
        const option = page.locator('[data-slot="command-item"],[cmdk-item],[role="option"]')
          .filter({ hasText: new RegExp(`^${symbol}\\b|^${base}\\b`, 'i') }).first();
        if (await option.count()) await option.click(); else await input.press('Enter');
      }
    }
    await sleep(TIMELINE_WAIT_MS);
    const rows = await page.evaluate(async (pattern) => {
      const dateRegex = new RegExp(pattern);
      const byTime = new Map();
      const parseShort = (value) => {
        const m = String(value || '').trim().replace(/,/g, '').replace(/%/g, '').match(/^([+−-]?\d+(?:\.\d+)?)\s*([kKmMbB])?$/);
        if (!m) return NaN;
        const n = parseFloat(m[1].replace('−', '-'));
        const unit = (m[2] || '').toLowerCase();
        return unit === 'b' ? n * 1e9 : unit === 'm' ? n * 1e6 : unit === 'k' ? n * 1e3 : n;
      };
      const scan = () => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const value = node.nodeValue || '';
          if (value.length < 14 || value.length > 120) continue;
          const match = value.match(dateRegex);
          if (!match) continue;
          const dt = match[1];
          const time = Math.floor(new Date(dt.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
          if (!Number.isFinite(time) || time <= 0) continue;
          let row = node.parentElement;
          let current = row;
          for (let depth = 0; depth < 6 && current && current !== document.body; depth++) {
            const parent = current.parentElement;
            if (!parent || parent === document.body) break;
            const dates = (parent.innerText || '').match(/20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/g);
            if (dates && dates.length > 1) break;
            row = parent; current = parent;
          }
          const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
          const after = text.slice(text.indexOf(dt) + dt.length).trim();
          const changeMatch = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
          const change = changeMatch ? parseFloat(changeMatch[1].replace('−', '-')) : 0;
          const tokens = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').split(/\s+/).filter(Boolean);
          const nums = tokens.map((raw) => ({ raw, val: parseShort(raw) })).filter((item) => Number.isFinite(item.val));
          if (nums.length < 6 || nums[0].val <= 0) continue;
          const hasLevel = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
          const offset = hasLevel ? 1 : 0;
          byTime.set(time, {
            time, dt, price: nums[0].val, chgPct: Number.isFinite(change) ? change : 0,
            emaDir: /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0,
            trades: nums[1]?.val ?? 0, trdLvl: hasLevel ? nums[2].val : 0,
            trdMin: nums[2 + offset]?.val ?? 0, tps: nums[3 + offset]?.val ?? 0,
            rsi: nums[4 + offset]?.val ?? 50, exp: nums[5 + offset]?.val ?? 0,
            expBtc: nums[6 + offset]?.val ?? 0, rangeLvl: 0
          });
        }
      };
      scan();
      let scroller = document.scrollingElement || document.documentElement;
      let maxDiff = 40;
      for (const el of document.querySelectorAll('div,main,section')) {
        const diff = el.scrollHeight - el.clientHeight;
        if (diff > maxDiff && /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) { maxDiff = diff; scroller = el; }
      }
      const top = scroller.scrollTop;
      for (let i = 0; i < 12; i++) {
        scroller.scrollTop += 320; scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 240)); scan();
      }
      scroller.scrollTop = top;
      return Array.from(byTime.values()).sort((a, b) => a.time - b.time).slice(-240);
    }, DT_REGEX.source);
    if (!Array.isArray(rows) || !rows.length) return false;
    const pack = { __timeline: true, symbol, count: rows.length, ts: Date.now(), updatedIso: new Date().toISOString(), source: 'CloudTimelineTab', rows };
    await fbRequest(`timelines/${symbol}`, 'PUT', pack);
    log('TL-OK', `⚡ Timeline ${symbol} (${rows.length}m) salvo no Firebase!`);
    return true;
  } catch (err) {
    log('TL-ERR', `Falha no Timeline ${symbol}: ${err.message}`);
    return false;
  }
}

async function main() {
  log('BOOT', `Coletor eAssets v4.2 | Hidratação: ${INITIAL_HYDRATION_SEC}s | Loop: ${PANEL_LOOP_MS / 1000}s | Moedas: ${EASSETS_COIN_LIMIT} (${EASSETS_JSON_FORMAT})`);
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'],
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    });
    await attachEassetsCaptureHooks(context);
    // Replace the closed Page reference on recovery so future cycles use the new page.
    let easPage = await context.newPage();
    const timelinePage = { page: null };
    await fbRequest('collector_heartbeat', 'PUT', { status: 'HYDRATING_120S', startedAt: Date.now(), coinLimit: EASSETS_COIN_LIMIT, format: EASSETS_JSON_FORMAT });
    await loginAndHydratePanelOnce(context, easPage);

    let lastPanelTick = 0;
    let cycle = 0;
    let lastQueueId = '';
    let timelineBusy = false;
    while (Date.now() < deadline) {
      if (Date.now() - lastPanelTick >= PANEL_LOOP_MS) {
        lastPanelTick = Date.now(); cycle++;
        try {
          if (easPage.isClosed()) {
            log('WARN', 'Aba principal fechou; criando uma nova e refazendo login/hidratação...');
            easPage = await context.newPage();
            await loginAndHydratePanelOnce(context, easPage);
          }
          const captured = await triggerPanelJsonModalAndCapture(easPage);
          const ok = await publishStandardizedJsonToCloud(captured.raw, captured.via || 'Panel-15s');
          await fbRequest('collector_heartbeat', 'PUT', {
            status: ok ? 'ONLINE_STREAMING' : 'WAITING_DATA', cycle,
            lastCaptureVia: captured.via || 'none', ts: Date.now(), intervalSec: PANEL_LOOP_MS / 1000,
            coinLimit: EASSETS_COIN_LIMIT, format: EASSETS_JSON_FORMAT
          });
        } catch (err) { log('LOOP-ERR', `Erro no ciclo #${cycle}: ${err.message}`); }
      }
      if (!timelineBusy) {
        const queue = await fbRequest('remote_queue', 'GET');
        if (queue?.symbol && queue.status === 'PENDING' && queue.id !== lastQueueId && Date.now() - Number(queue.ts || 0) < 120000) {
          lastQueueId = queue.id; timelineBusy = true;
          fbRequest('remote_queue', 'PATCH', { status: 'PROCESSING', startedAt: Date.now() })
            .then(() => harvestCoinTimelineInDedicatedTab(context, timelinePage, queue.symbol))
            .then(() => fbRequest('remote_queue', 'PATCH', { status: 'DONE', completedAt: Date.now() }))
            .catch((err) => log('QUEUE-ERR', err.message))
            .finally(() => { timelineBusy = false; });
        }
      }
      await sleep(2000);
    }
    log('DONE', `Turno de ${MAX_RUN_MINUTES} min concluído (${cycle} ciclos).`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});

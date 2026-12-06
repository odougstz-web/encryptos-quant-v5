/**
 * ENCRYPTOS CLOUD COLLECTOR v2.0 — cloud-worker/collector.js
 * Foco Etapa 1: Automação 100% da Coleta do eAssets na Nuvem -> Firebase Realtime Database
 *
 * Como opera na nuvem (baseado no AutoBridge v11.5):
 * 1. Abre https://eassets.ai/panel, faz login automático (ou usa cookies) e aguarda 40 SEGUNDOS
 *    na primeira vez para carregar 100% dos indicadores e streams da página.
 * 2. Mantém a página aberta viva (ZERO F5/reload) atualizando em tempo real na memória.
 * 3. A cada 15 segundos: clica no botão JSON -> seleciona 50 moedas, candles e Compacted/Raw ->
 *    captura o JSON direto na memória (Clipboard/Blob/API Hook do v11.5) -> grava no Firebase!
 * 4. Usa uma 2ª aba isolada caso o iPhone peça o Timeline 1m (remote_queue), sem mexer no Painel!
 */

'use strict';

const { chromium } = require('playwright');

/* =========================================================================
 * 1. CONFIGURAÇÕES DO ROBÔ NA NUVEM (VARIÁVEIS DE AMBIENTE)
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');

const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const EASSETS_EMAIL = String(process.env.EASSETS_EMAIL || '').trim();
const EASSETS_PASSWORD = String(process.env.EASSETS_PASSWORD || '').trim();
const EASSETS_COOKIES_JSON = String(process.env.EASSETS_COOKIES_JSON || '').trim();

// Parâmetros exatos do Painel eAssets
const INITIAL_HYDRATION_SEC = Math.max(15, Number(process.env.INITIAL_HYDRATION_SEC || 40)); // 40s na 1ª carga!
const PANEL_LOOP_MS = Math.max(10000, Number(process.env.PANEL_LOOP_SEC || 15) * 1000);      // Loop a cada 15s
const EASSETS_COIN_LIMIT = Math.max(10, Number(process.env.EASSETS_COIN_LIMIT || 50));       // 50 moedas
const EASSETS_CANDLES_LIMIT = Math.max(1, Number(process.env.EASSETS_CANDLES_LIMIT || 1));   // Candles/minutos (1 p/ rows, 15-50 p/ full)
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').toLowerCase(); // 'compacted' ou 'raw'

const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 55));
const TIMELINE_WAIT_MS = 15000;
const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
const EASSETS_LOGIN_URL = 'https://eassets.ai/login';

const SKIP_META_KEYS = new Set([
  'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope',
  'symbols', 'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount'
]);

const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

/* =========================================================================
 * 2. UTILITÁRIOS E CLIENTE REST FIREBASE (PADRÃO v11.5)
 * ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [${tag}] ${msg}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normSym(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.toUpperCase().trim()
    .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
    .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!s || ['USDT', 'USDC', 'TIMELINE', 'PANEL', 'LIVE'].includes(s)) return '';
  if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|USD|BUSD|FDUSD)$/.test(s)) s += 'USDT';
  return /^[A-Z0-9]{4,22}$/.test(s) ? s : '';
}

async function fbRequest(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL || !FIREBASE_DB_URL.startsWith('http')) return null;
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQ}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: bodyObj !== null && method !== 'GET' ? JSON.stringify(bodyObj) : undefined,
      signal: ctrl.signal
    });
    if (!res.ok) {
      log('FB-WARN', `HTTP ${res.status} em ${cleanPath}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    log('FB-ERR', `Falha de rede Firebase (${cleanPath}): ${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* =========================================================================
 * 3. INJEÇÃO DOS HOOKS DO v11.5 (CLIPBOARD + BLOB + DATATRANSFER + JSON.PARSE)
 * ========================================================================= */
async function attachEassetsCaptureHooks(context) {
  await context.addInitScript(() => {
    if (window.__eqCloudHooksInstalled) return;
    window.__eqCloudHooksInstalled = true;

    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
    window.__cloudLatestApiJson = '';

    const isLikelyEassetsJson = (txt) => {
      if (typeof txt !== 'string' || txt.length < 80) return false;
      const trimmed = txt.trim();
      if (!/^[\[{]/.test(trimmed)) return false;
      const head = trimmed.slice(0, 15000);
      return head.includes('USDT') && (
        head.includes('"trades_second') ||
        head.includes('"exp_btc') ||
        head.includes('"oi_trend') ||
        head.includes('"range_level') ||
        head.includes('"lsr') ||
        head.includes('"manifest"') ||
        head.includes('"price')
      );
    };

    const storeCapture = (txt, via) => {
      if (isLikelyEassetsJson(txt)) {
        window.__cloudCapturedJson = txt;
        window.__cloudCaptureVia = via;
      }
    };

    // 1. Hook navigator.clipboard.writeText (igual ao Userscript v11.5)
    try {
      const clipProto = window.Clipboard?.prototype;
      if (clipProto && typeof clipProto.writeText === 'function') {
        const origProtoWrite = clipProto.writeText;
        clipProto.writeText = async function (txt) {
          storeCapture(txt, 'Clipboard.prototype');
          try { return await origProtoWrite.call(this, txt); } catch (_) { return undefined; }
        };
      }
      if (navigator.clipboard) {
        navigator.clipboard.writeText = async function (txt) {
          storeCapture(txt, 'navigator.clipboard');
          return undefined;
        };
      }
    } catch (_) {}

    // 2. Hook document.execCommand('copy') + Evento copy + DataTransfer
    try {
      if (window.DataTransfer?.prototype?.setData) {
        const origSetData = window.DataTransfer.prototype.setData;
        window.DataTransfer.prototype.setData = function (fmt, data) {
          if (typeof data === 'string') storeCapture(data, 'DataTransfer');
          return origSetData.apply(this, arguments);
        };
      }
      document.addEventListener('copy', (ev) => {
        try {
          const sel = window.getSelection()?.toString() || '';
          if (sel) storeCapture(sel, 'SelectionCopy');
          const cd = ev.clipboardData?.getData('text/plain') || '';
          if (cd) storeCapture(cd, 'CopyEvent');
        } catch (_) {}
      }, true);
    } catch (_) {}

    // 3. Hook Blob (caso o botão gere JSON em memória p/ download/cópia)
    try {
      const OrigBlob = window.Blob;
      window.Blob = function (parts, opts) {
        const b = new OrigBlob(parts, opts);
        try {
          if (Array.isArray(parts) && b.size > 100 && b.size < 25000000) {
            const joined = parts.map((p) => (typeof p === 'string' ? p : '')).join('');
            storeCapture(joined, 'Blob');
          }
        } catch (_) {}
        return b;
      };
      window.Blob.prototype = OrigBlob.prototype;
    } catch (_) {}

    // 4. Hook JSON.parse da rede do eAssets (igual ao v11.5)
    try {
      const origParse = JSON.parse;
      JSON.parse = function (txt, rev) {
        const res = origParse.call(this, txt, rev);
        if (typeof txt === 'string' && txt.length > 200 && txt.length < 25000000 && res && typeof res === 'object') {
          if (isLikelyEassetsJson(txt)) {
            window.__cloudLatestApiJson = txt;
          }
        }
        return res;
      };
    } catch (_) {}
  });
}

/* =========================================================================
 * 4. LOGIN ÚNICO + HIDRATAÇÃO INICIAL DE 40 SEGUNDOS DO /PANEL
 * ========================================================================= */
async function loginAndHydratePanelOnce(context, easPage) {
  if (EASSETS_COOKIES_JSON) {
    try {
      const cookies = JSON.parse(EASSETS_COOKIES_JSON);
      if (Array.isArray(cookies) && cookies.length) {
        await context.addCookies(cookies);
        log('AUTH', `Sessão restaurada via EASSETS_COOKIES_JSON (${cookies.length} cookies).`);
      }
    } catch (_) {
      log('WARN', 'EASSETS_COOKIES_JSON inválido; seguindo para login via e-mail e senha.');
    }
  }

  log('NAV', `Abrindo ${EASSETS_PANEL_URL}...`);
  await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await sleep(4000);

  const checkNeedsLogin = async () => {
    const url = easPage.url();
    if (/\/login|\/signin|\/auth/i.test(url)) return true;
    const pwdCount = await easPage.locator('input[type="password"]').count().catch(() => 0);
    if (pwdCount > 0) return true;
    const loginBtnCount = await easPage.locator('a[href*="login"], button:has-text("Sign in"), button:has-text("Login"), button:has-text("Entrar")').count().catch(() => 0);
    const hasCoins = await easPage.evaluate(() => (document.body?.innerText || '').includes('USDT')).catch(() => false);
    return loginBtnCount > 0 && !hasCoins;
  };

  if (await checkNeedsLogin()) {
    if (!EASSETS_EMAIL || !EASSETS_PASSWORD) {
      log('ERR', 'Página pediu login, mas EASSETS_EMAIL / EASSETS_PASSWORD não foram configurados nos Secrets!');
    } else {
      log('AUTH', `Autenticando conta ${EASSETS_EMAIL.slice(0, 3)}*** no eAssets...`);
      if (!/\/login|\/signin/i.test(easPage.url())) {
        await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
        await sleep(2500);
      }

      const emailLoc = easPage.locator('input[type="email"], input[name*="email" i], input[autocomplete="email"], input[type="text"]').first();
      const passLoc = easPage.locator('input[type="password"]').first();

      await emailLoc.waitFor({ state: 'visible', timeout: 15000 });
      await emailLoc.fill(EASSETS_EMAIL);
      await sleep(300);
      await passLoc.fill(EASSETS_PASSWORD);
      await sleep(300);

      const submitBtn = easPage.locator('button[type="submit"], button:has-text("Sign in"), button:has-text("Login"), button:has-text("Entrar"), button:has-text("Continue")').first();
      if (await submitBtn.count()) {
        await submitBtn.click();
      } else {
        await passLoc.press('Enter');
      }

      await sleep(6000);
      if (!easPage.url().includes('/panel')) {
        await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      }
    }
  }

  // ESPERA INICIAL OBRIGATÓRIA (~40s) APENAS NA 1ª VEZ PARA CARREGAR TODAS AS INFORMAÇÕES DA PÁGINA!
  log('HYDRATE', `Aguardando ${INITIAL_HYDRATION_SEC}s iniciais para o painel carregar 100% dos indicadores...`);
  const stepSec = 5;
  for (let elapsed = 0; elapsed < INITIAL_HYDRATION_SEC; elapsed += stepSec) {
    await sleep(stepSec * 1000);
    const status = await easPage.evaluate(() => {
      const txt = document.body?.innerText || '';
      const matches = txt.match(/\b[A-Z0-9]{2,14}USDT\b/g);
      return { visibleCoins: matches ? new Set(matches).size : 0 };
    }).catch(() => ({ visibleCoins: 0 }));

    log('HYDRATE', `Carregando painel (${Math.min(INITIAL_HYDRATION_SEC, elapsed + stepSec)}s/${INITIAL_HYDRATION_SEC}s) -> ${status.visibleCoins} pares visíveis na tela`);
  }

  log('READY', 'Painel 100% hidratado! Ele permanecerá aberto na nuvem enviando dados sem recarregar.');
}

/* =========================================================================
 * 5. EXTRAÇÃO DO MODAL DE JSON A CADA 15s (50 MOEDAS + CANDLES + COMPACTED/RAW)
 * ========================================================================= */
async function triggerPanelJsonModalAndCapture(easPage) {
  // Limpa apenas a captura do clique anterior, mantendo a página viva sem reload!
  await easPage.evaluate(() => {
    window.__cloudCapturedJson = '';
    window.__cloudCaptureVia = '';
  });

  // 1. Localiza e abre o botão do painel de exportação JSON / AI no topo do eAssets
  const triggerOpened = await easPage.evaluate(async () => {
    const firePointerClick = (el) => {
      if (!el) return;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      el.click();
    };

    const existingOpen = document.querySelector(
      '[role="dialog"][data-state="open"], [data-slot="popover-content"][data-state="open"], [data-slot="dialog-content"]'
    );
    if (existingOpen && /json|compact|raw|rows|full|copy|copiar/i.test(existingOpen.innerText || '')) {
      return { opened: true, label: 'already-open' };
    }

    const buttons = Array.from(document.querySelectorAll('button, [role="button"], [data-slot="popover-trigger"], [data-slot="dialog-trigger"]'))
      .filter((el) => el.offsetParent !== null);

    // Prioriza botão explícito de JSON / AI / Export (ignorando Timeline e seletor de moeda BTCUSDT)
    const jsonBtn = buttons.find((el) => {
      const txt = `${el.innerText || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
      if (/timeline|\b[A-Z0-9]{2,12}USDT\b/i.test(txt)) return false;
      if (/\bjson\b|copiar json|copy json|export|ai\b|ia\b|llm|claude|prompt/i.test(txt)) return true;
      return Boolean(el.querySelector('.lucide-braces, .lucide-file-json, .lucide-code, .lucide-sparkles, .lucide-bot, .lucide-share-2, .lucide-download'));
    });

    if (!jsonBtn) return { opened: false, label: 'not-found' };
    firePointerClick(jsonBtn);
    return { opened: true, label: (jsonBtn.innerText || jsonBtn.title || 'icon-btn').trim().slice(0, 30) };
  });

  if (triggerOpened.opened) {
    await sleep(450);

    // 2. Dentro do painel que abriu: configura 50 moedas, candles/minutos, Compacted/Raw e clica em Copiar!
    await easPage.evaluate(async ({ coinLimit, candlesLimit, jsonFormat }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));

      const setReactValue = (inp, val) => {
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

      const clickClean = (el) => {
        if (!el) return;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        el.click();
      };

      const dialog = document.querySelector(
        '[role="dialog"][data-state="open"], [data-slot="popover-content"][data-state="open"], [data-slot="dialog-content"], [data-radix-popper-content-wrapper]'
      ) || document.body;

      // A) Seleciona formato Compacted (rows/compact) vs Completo (raw/full) PRIMEIRO (pois pode habilitar campos de candles)
      const wantRaw = jsonFormat === 'raw' || jsonFormat === 'full' || jsonFormat === 'completo';
      const fmtRegex = wantRaw
        ? /\b(raw|full|completo|complete|series)\b/i
        : /\b(compacted|compact|rows|compacto|compactado|summary|resumo)\b/i;

      const allBtns1 = Array.from(dialog.querySelectorAll('button, [role="tab"], [role="radio"], [role="option"], [role="menuitem"], label'));
      const fmtBtn = allBtns1.find((el) => {
        const t = `${el.innerText || ''} ${el.getAttribute('value') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        return t.length > 0 && t.length <= 36 && fmtRegex.test(t) && !/copy|copiar/i.test(t);
      });
      if (fmtBtn) {
        clickClean(fmtBtn);
        await wait(200);
      }

      // B) Seleciona Quantidade de Moedas (ex: 50) e Quantidade de Candles/Minutos (se houver inputs ou pílulas)
      const inputs = Array.from(dialog.querySelectorAll('input[type="number"], input[type="text"], input:not([type])'));
      let coinSetViaInput = false;

      for (const inp of inputs) {
        const ctxText = `${inp.name || ''} ${inp.placeholder || ''} ${inp.closest('label, div')?.innerText || ''}`.toLowerCase();
        if (/symbol|coin|moeda|ativ|par|top|row/i.test(ctxText)) {
          setReactValue(inp, coinLimit);
          coinSetViaInput = true;
        } else if (/candle|bar|min|limit|period|hist|vela/i.test(ctxText) && wantRaw) {
          setReactValue(inp, candlesLimit);
        }
      }

      if (!coinSetViaInput) {
        const limitStr = String(coinLimit);
        const allBtns2 = Array.from(dialog.querySelectorAll('button, [role="radio"], [role="tab"], [role="option"]'));
        const coinBtn = allBtns2.find((el) => {
          const t = (el.innerText || el.textContent || '').trim();
          const parentTxt = (el.parentElement?.innerText || '').toLowerCase();
          if (/candle|vela|minuto/i.test(parentTxt) && !/coin|symbol|moeda/i.test(parentTxt)) return false;
          return t === limitStr || new RegExp(`^(top\\s*)?${limitStr}(\\s*(coins|symbols|moedas|ativos))?$`, 'i').test(t);
        });
        if (coinBtn) {
          clickClean(coinBtn);
          await wait(180);
        }
      }

      // Se modo Raw/Completo e existir seletor de candles por botão (ex: 15, 30, 50)
      if (wantRaw && candlesLimit > 1) {
        const cStr = String(candlesLimit);
        const allBtns3 = Array.from(dialog.querySelectorAll('button, [role="radio"], [role="tab"]'));
        const candleBtn = allBtns3.find((el) => {
          const t = (el.innerText || '').trim();
          const parentTxt = (el.parentElement?.innerText || '').toLowerCase();
          return /candle|bar|vela|min|limit/i.test(parentTxt) && (t === cStr || t === `${cStr}m` || t === `${cStr}v`);
        });
        if (candleBtn) {
          clickClean(candleBtn);
          await wait(180);
        }
      }

      // C) Clica no botão final de Copiar / Copy JSON!
      const finalBtns = Array.from(dialog.querySelectorAll('button, [role="button"], [role="menuitem"]'));
      const copyBtn = finalBtns.find((el) => {
        const t = `${el.innerText || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        if ( wantRaw && /\b(compacted|compact|rows)\b/i.test(t) ) return false;
        if ( !wantRaw && /\b(raw|full|completo)\b/i.test(t) ) return false;
        return /\b(copy|copiar)\b/i.test(t) || Boolean(el.querySelector('.lucide-copy, .lucide-clipboard, .lucide-check'));
      }) || finalBtns.find((el) => {
        const t = (el.innerText || '').trim();
        return fmtRegex.test(t);
      });

      if (copyBtn) {
        clickClean(copyBtn);
        await wait(350);
      }

      // Se o modal exibir o JSON em uma <textarea> ou <pre>, garante leitura direta
      if (!window.__cloudCapturedJson || window.__cloudCapturedJson.length < 80) {
        const codeEl = dialog.querySelector('textarea, pre, code');
        const rawTxt = codeEl ? (codeEl.value || codeEl.textContent || '').trim() : '';
        if (rawTxt.length > 80 && /^[\[{]/.test(rawTxt)) {
          window.__cloudCapturedJson = rawTxt;
          window.__cloudCaptureVia = 'DialogPreview';
        }
      }
    }, {
      coinLimit: EASSETS_COIN_LIMIT,
      candlesLimit: EASSETS_CANDLES_LIMIT,
      jsonFormat: EASSETS_JSON_FORMAT
    });
  }

  // Aguarda até 1,2s caso a geração do JSON no React seja assíncrona após o clique
  let captured = { raw: '', via: '' };
  for (let attempt = 0; attempt < 6; attempt++) {
    captured = await easPage.evaluate(() => ({
      raw: window.__cloudCapturedJson || '',
      via: window.__cloudCaptureVia || ''
    }));
    if (captured.raw && captured.raw.length > 80) break;
    await sleep(200);
  }

  // Fecha qualquer modal/popover aberto com Escape para manter o painel limpo e leve
  await easPage.keyboard.press('Escape').catch(() => {});

  // Fallback 1: JSON interceptado direto da API interna do eAssets (igual ao v11.5)
  if (!captured.raw || captured.raw.length < 80) {
    const apiFallback = await easPage.evaluate(() => window.__cloudLatestApiJson || '');
    if (apiFallback && apiFallback.length > 80) {
      captured = { raw: apiFallback, via: 'API-Intercept-v11.5' };
    }
  }

  // Fallback 2: Leitura direta da tabela DOM visível (scrapeVisibleTableToStandardJson do v11.5)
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
      captured = { raw: domFallback, via: 'DOM-Table-v11.5' };
    }
  }

  return captured;
}

/* =========================================================================
 * 6. PADRONIZAÇÃO ESTRITA DE 50 MOEDAS & GRAVAÇÃO NO FIREBASE (PADRÃO v11.5)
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

  // Garante sempre BTCUSDT presente para o Filtro Mestre do index.html e chart.html
  const btcPair = entries.find(([k]) => normSym(k) === 'BTCUSDT');
  if (btcPair) addCoin(btcPair[0], btcPair[1]);

  for (const [k, v] of entries) {
    if (Object.keys(stdCoins).length >= EASSETS_COIN_LIMIT) break;
    addCoin(k, v);
  }

  const finalCount = Object.keys(stdCoins).length;
  if (finalCount === 0) return false;

  // Inclui tanto `data` quanto `coins` para 100% de compatibilidade com index.html, chart.html, backtest.html e cloud-sync.js!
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
      await tlPageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(6000);
    }
    const page = tlPageRef.page;

    // Abre o popover Timeline (se estiver fechado em layout compacto)
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button'));
      const tlBtn = btns.find((b) => /\btimeline\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-activity'));
      if (tlBtn && tlBtn.getAttribute('data-state') === 'closed') tlBtn.click();
    });
    await sleep(700);

    // Seleciona a moeda no combobox Radix (data-slot="popover-trigger" com chevrons-up-down)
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
 * 8. LOOP PRINCIPAL CONTÍNUO NA NUVEM (PAINEL SEMPRE VIVO A CADA 15s)
 * ========================================================================= */
async function main() {
  log('BOOT', `Iniciando Coletor eAssets Nuvem v2.0 | Hidratação: ${INITIAL_HYDRATION_SEC}s | Loop: ${PANEL_LOOP_MS / 1000}s | Limite: ${EASSETS_COIN_LIMIT} moedas (${EASSETS_JSON_FORMAT})`);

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
      status: 'HYDRATING_40S',
      startedAt: Date.now(),
      coinLimit: EASSETS_COIN_LIMIT,
      format: EASSETS_JSON_FORMAT
    });

    // Abre e hidrata por 40s apenas na primeira vez!
    await loginAndHydratePanelOnce(context, easPage);

    let lastPanelTick = 0;
    let cycleCount = 0;
    let lastHandledQueueId = '';
    let tlBusy = false;

    while (Date.now() < deadlineMs) {
      const now = Date.now();

      // 1. Ciclo principal de 15 em 15 segundos na aba viva do /panel (zero reload!)
      if (now - lastPanelTick >= PANEL_LOOP_MS) {
        lastPanelTick = now;
        cycleCount++;

        try {
          if (easPage.isClosed()) {
            log('WARN', 'Aba principal fechou inesperadamente; reabrindo...');
            await loginAndHydratePanelOnce(context, easPage);
          }

          const captured = await triggerPanelJsonModalAndCapture(easPage);
          const ok = await publishStandardizedJsonToCloud(captured.raw, captured.via || 'Modal-15s');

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

      // 2. Verifica se o iPhone pediu algum Timeline específico em paralelo (usa 2ª aba sem interromper o painel!)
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

    log('DONE', `Turno de ${MAX_RUN_MINUTES} min concluído (${cycleCount} extrações enviadas). Pronto para o próximo turno automático.`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
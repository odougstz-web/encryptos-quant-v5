/**
 * ENCRYPTOS CLOUD COLLECTOR v1.1 — cloud-worker/collector.js
 * Roda 100% na Nuvem (GitHub Actions Free 7GB RAM / Docker / Node 20+)
 *
 * Fluxo Otimizado em Tempo Real (15 em 15 segundos):
 * 1. Painel eAssets -> Abre menu JSON -> Seleciona 50 moedas -> Escolhe Compacted ou Raw -> Copia -> Envia p/ Nuvem a cada 15s!
 * 2. Timeline 1m sob demanda (iPhone / Watchlist) -> Seletor Radix -> 15s + Rolagem -> /timelines/{SYM}
 * 3. Liquidez Profunda 5 Corretoras + CoinGlass em paralelo (sem atrasar o loop de 15s do painel!)
 */

'use strict';

const { chromium } = require('playwright');

/* =========================================================================
 * 1. CONFIGURAÇÕES & VARIÁVEIS DE AMBIENTE (LOOP REAL-TIME 15s / 50 MOEDAS)
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');

const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const EASSETS_EMAIL = String(process.env.EASSETS_EMAIL || '').trim();
const EASSETS_PASSWORD = String(process.env.EASSETS_PASSWORD || '').trim();
const EASSETS_COOKIES_JSON = String(process.env.EASSETS_COOKIES_JSON || '').trim();

// Opções exatas da coleta rápida do Painel eAssets: 50 moedas | 'compacted' ou 'raw' | a cada 15s!
const EASSETS_COIN_LIMIT = Math.max(10, Number(process.env.EASSETS_COIN_LIMIT || 50));
const EASSETS_JSON_FORMAT = String(process.env.EASSETS_JSON_FORMAT || 'compacted').toLowerCase(); // 'compacted' ou 'raw'
const PANEL_LOOP_MS = Math.max(10000, Number(process.env.PANEL_LOOP_SEC || 15) * 1000);

const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 50));
const QUEUE_POLL_MS = 2500;
const LIQ_ROTATION_MS = 20000;
const TIMELINE_WAIT_MS = 15000;

const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
const EASSETS_LOGIN_URL = 'https://eassets.ai/login';
const COINGLASS_OB_URL = 'https://www.coinglass.com/large-orderbook-statistics/';

const WATCHLIST_COINS = String(
  process.env.WATCHLIST_COINS || 'BTCUSDT,ETHUSDT,SOLUSDT,SUIUSDT,XRPUSDT,DOGEUSDT,BNBUSDT,LINKUSDT'
)
  .split(',')
  .map((s) => normSym(s))
  .filter(Boolean);

const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

/* =========================================================================
 * 2. UTILITÁRIOS E CLIENTE FIREBASE REST (COM LIMPEZA ANTI-COTA)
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
  if (!s || ['USDT', 'USDC', 'PANEL', 'TIMELINE'].includes(s)) return '';
  if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|BUSD|FDUSD|USD)$/.test(s)) {
    s += 'USDT';
  }
  return /^[A-Z0-9]{4,22}$/.test(s) ? s : '';
}

function splitSymbol(sym) {
  const full = normSym(sym) || 'BTCUSDT';
  const m = full.match(/^([A-Z0-9]+?)(USDT|USDC|FDUSD|BUSD|USD)$/);
  const base = m ? m[1] : full;
  const slug = base.startsWith('1000') && base.length > 5 && base !== '1000SATS' ? base.slice(4) : base;
  return { full, base, slug };
}

function fmtPrice(p) {
  if (!Number.isFinite(p) || p <= 0) return 0;
  if (p >= 10000) return Number(p.toFixed(1));
  if (p >= 100) return Number(p.toFixed(2));
  if (p >= 1) return Number(p.toFixed(3));
  if (p >= 0.01) return Number(p.toFixed(5));
  return Number(p.toFixed(6));
}

async function fetchJsonSafe(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeout || 9000);
  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers || { accept: 'application/json' },
      body: opts.body || undefined,
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fbRequest(path, method = 'GET', bodyObj = null) {
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const authQuery = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${authQuery}`;
  return await fetchJsonSafe(url, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: bodyObj !== null ? JSON.stringify(bodyObj) : undefined,
    timeout: 12000
  });
}

/* =========================================================================
 * 3. MOTOR DE LIQUIDEZ 5 CORRETORAS + COINGLASS SNIFFER NA NUVEM
 * ========================================================================= */
async function collectCoinGlassOrders(cgPage, symbol, refPrice) {
  if (!cgPage) return { walls: [], open: 0, cancelled: 0 };
  const { full, slug } = splitSymbol(symbol);
  const captured = [];
  let openCnt = 0;
  let cancelledCnt = 0;

  const onResponse = async (res) => {
    try {
      const ct = res.headers()['content-type'] || '';
      if (!ct.includes('json')) return;
      const json = await res.json();
      const root = json?.data && typeof json.data === 'object' && !Array.isArray(json.data) ? json.data : json;
      const arrays = Array.isArray(root)
        ? [root]
        : ['list', 'orders', 'largeOrders', 'walls', 'openOrders', 'items'].map((k) => root?.[k]).filter(Array.isArray);

      for (const arr of arrays) {
        if (!arr.length || typeof arr[0] !== 'object') continue;
        if (!('limit_price' in arr[0] || 'current_usd_value' in arr[0] || 'order_side' in arr[0])) continue;
        for (const it of arr) {
          const st = Number(it.order_state ?? it.state ?? 1);
          if (st === 3 || st === 4) { cancelledCnt++; continue; }
          if (st !== 1) continue;
          openCnt++;
          const p = parseFloat(it.limit_price ?? it.orderPrice ?? it.price);
          const usd = parseFloat(it.current_usd_value ?? it.start_usd_value ?? it.usd ?? 0);
          if (!Number.isFinite(p) || !Number.isFinite(usd) || usd < 8000) continue;
          const side = it.order_side !== undefined
            ? (Number(it.order_side) === 1 ? 'ASK' : 'BID')
            : (p >= refPrice ? 'ASK' : 'BID');
          captured.push({ price: p, usd, side, ex: 'CG', mkt: 'CG' });
        }
      }
    } catch (_) {}
  };

  cgPage.on('response', onResponse);
  try {
    await cgPage.goto(`${COINGLASS_OB_URL}${encodeURIComponent(slug)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 14000
    });
    await sleep(3200);
  } catch (_) {
    // Segue com 5-Ex mesmo se CoinGlass bloquear/oscilar
  } finally {
    cgPage.off('response', onResponse);
  }

  if (captured.length) {
    log('COINGLASS', `${full}: ${captured.length} baleias capturadas (canceladas: ${cancelledCnt})`);
  }
  return { walls: captured, open: openCnt, cancelled: cancelledCnt };
}

async function harvest5ExAndCoinglassLiquidity(symbol, cgPage = null) {
  const { full, base, slug } = splitSymbol(symbol);

  let tk = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${full}`);
  if (!tk || !Number(tk.price)) {
    tk = await fetchJsonSafe(`https://api.binance.com/api/v3/ticker/price?symbol=${full}`);
  }
  const refPrice = Number(tk?.price || 0);
  if (!refPrice) return null;

  const [binPerp, binSpot, bybit, okx, hyper, cgData] = await Promise.all([
    fetchJsonSafe(`https://fapi.binance.com/fapi/v1/depth?symbol=${full}&limit=1000`),
    fetchJsonSafe(`https://api.binance.com/api/v3/depth?symbol=${base}USDT&limit=5000`),
    fetchJsonSafe(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${full}&limit=200`),
    fetchJsonSafe(`https://www.okx.com/api/v5/market/books?instId=${base}-USDT-SWAP&sz=400`),
    fetchJsonSafe('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'l2Book', coin: slug })
    }),
    collectCoinGlassOrders(cgPage, full, refPrice)
  ]);

  const rawWalls = [...(cgData.walls || [])];
  const ingestBook = (levels, side, ex, mkt) => {
    if (!Array.isArray(levels)) return;
    for (const lv of levels) {
      const p = parseFloat(Array.isArray(lv) ? lv[0] : lv.px);
      const q = parseFloat(Array.isArray(lv) ? lv[1] : lv.sz);
      if (!Number.isFinite(p) || !Number.isFinite(q)) continue;
      const usd = p * q;
      if (usd >= 3500) rawWalls.push({ price: p, usd, side, ex, mkt });
    }
  };

  if (binPerp) { ingestBook(binPerp.asks, 'ASK', 'BIN', 'PERP'); ingestBook(binPerp.bids, 'BID', 'BIN', 'PERP'); }
  if (binSpot) { ingestBook(binSpot.asks, 'ASK', 'BIN', 'SPOT'); ingestBook(binSpot.bids, 'BID', 'BIN', 'SPOT'); }
  if (bybit?.result) { ingestBook(bybit.result.a, 'ASK', 'BYB', 'PERP'); ingestBook(bybit.result.b, 'BID', 'BYB', 'PERP'); }
  if (okx?.data?.[0]) { ingestBook(okx.data[0].asks, 'ASK', 'OKX', 'PERP'); ingestBook(okx.data[0].bids, 'BID', 'OKX', 'PERP'); }
  if (Array.isArray(hyper?.levels)) {
    ingestBook(hyper.levels[0], 'BID', 'HL', 'PERP');
    ingestBook(hyper.levels[1], 'ASK', 'HL', 'PERP');
  }

  const minP = refPrice * 0.55;
  const maxP = refPrice * 1.45;
  const step = refPrice * 0.0028;
  const buckets = new Map();

  for (const w of rawWalls) {
    if (!w || w.price < minP || w.price > maxP || w.usd < 3000) continue;
    const side = w.price >= refPrice ? 'ASK' : 'BID';
    const bKey = `${side}|${Math.round(w.price / step)}`;
    const cur = buckets.get(bKey) || { wp: 0, usd: 0, side, mktSet: new Set(), exSet: new Set() };
    cur.wp += w.price * w.usd;
    cur.usd += w.usd;
    cur.mktSet.add(w.mkt || 'PERP');
    cur.exSet.add(w.ex || 'EX');
    buckets.set(bKey, cur);
  }

  const merged = [];
  let totAbove = 0;
  let totBelow = 0;

  buckets.forEach((b) => {
    if (b.usd <= 0) return;
    const price = fmtPrice(b.wp / b.usd);
    const distPct = Number((((price - refPrice) / refPrice) * 100).toFixed(2));
    if (Math.abs(distPct) < 0.03) return;
    if (b.side === 'ASK') totAbove += b.usd;
    else totBelow += b.usd;

    merged.push({
      price,
      usd: Math.round(b.usd),
      side: b.side,
      ex: Array.from(b.exSet).slice(0, 2).join('+'),
      mkt: b.exSet.has('CG') ? 'CG' : (b.mktSet.size > 1 ? 'P+S' : Array.from(b.mktSet)[0]),
      distPct
    });
  });

  const topAsks = merged.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 22);
  const topBids = merged.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 22);
  const walls = [...topAsks, ...topBids].sort((a, b) => b.usd - a.usd);
  const sumTot = Math.max(1, totAbove + totBelow);
  const askSharePct = Math.round((totAbove / sumTot) * 100);

  const pack = {
    symbol: full,
    refPrice,
    source: cgData.walls.length ? 'CLOUD 5-EX + COINGLASS' : 'CLOUD 5-EX DEEP BOOK',
    updatedAt: Date.now(),
    totalAboveUsd: Math.round(totAbove),
    totalBelowUsd: Math.round(totBelow),
    askSharePct,
    bidSharePct: 100 - askSharePct,
    magnetBias: totAbove >= totBelow * 1.22 ? '🧲 ACIMA (Ímã Short Squeeze)' : totBelow >= totAbove * 1.22 ? '🩸 ABAIXO (Ímã Long Flush)' : '⚖️ EQUILIBRADO',
    signalBadge: totAbove >= totBelow * 1.22 ? 'SQUEEZE ▲' : totBelow >= totAbove * 1.22 ? 'FLUSH ▼' : 'NEUTRO',
    spoofingWarning: cgData.cancelled >= 6 && cgData.cancelled > Math.max(1, cgData.open) * 1.35,
    summary: { placed1h: cgData.open || walls.length, cancelled1h: cgData.cancelled || 0 },
    poolsAbove: topAsks.slice(0, 6),
    poolsBelow: topBids.slice(0, 6),
    walls
  };

  await fbRequest(`liquidity/${full}`, 'PUT', pack);
  log('LIQ-CLOUD', `${full} gravado (${walls.length} paredes | ${pack.signalBadge})`);
  return pack;
}

/* =========================================================================
 * 4. AUTENTICAÇÃO E COLETOR EASSETS (PAINEL 500+ MOEDAS + TIMELINE 1M)
 * ========================================================================= */
async function ensureEassetsAuthenticated(context, easPage) {
  // Intercepta globalmente Clipboard e execCommand('copy') antes de qualquer script da página rodar
  await context.addInitScript(() => {
    window.__cloudCapturedClip = '';
    const hookClip = () => {
      try {
        if (navigator.clipboard) {
          navigator.clipboard.writeText = async (txt) => {
            if (typeof txt === 'string' && txt.length > 40) {
              window.__cloudCapturedClip = txt;
            }
            return Promise.resolve();
          };
        }
      } catch (_) {}
    };
    hookClip();
    document.addEventListener('copy', (e) => {
      try {
        const sel = window.getSelection()?.toString() || '';
        if (sel.length > 40) window.__cloudCapturedClip = sel;
        const clipData = e.clipboardData?.getData('text/plain') || '';
        if (clipData.length > 40) window.__cloudCapturedClip = clipData;
      } catch (_) {}
    });
  });

  if (EASSETS_COOKIES_JSON) {
    try {
      const parsed = JSON.parse(EASSETS_COOKIES_JSON);
      if (Array.isArray(parsed) && parsed.length) {
        await context.addCookies(parsed);
        log('EASSETS', `Cookies de sessão injetados (${parsed.length} cookies).`);
      }
    } catch (e) {
      log('WARN', 'EASSETS_COOKIES_JSON inválido; tentando login por e-mail/senha se configurado.');
    }
  }

  await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await sleep(3500);

  const currentUrl = easPage.url();
  const needsLogin = /login|signin|auth/i.test(currentUrl) ||
    (await easPage.locator('input[type="password"]').count()) > 0;

  if (needsLogin && EASSETS_EMAIL && EASSETS_PASSWORD) {
    log('EASSETS', 'Realizando login automático na nuvem...');
    try {
      if (!/login|signin/i.test(currentUrl)) {
        await easPage.goto(EASSETS_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await sleep(1500);
      }
      const emailInput = easPage.locator('input[type="email"], input[name*="email" i], input[placeholder*="mail" i]').first();
      const passInput = easPage.locator('input[type="password"]').first();
      await emailInput.fill(EASSETS_EMAIL);
      await passInput.fill(EASSETS_PASSWORD);
      await passInput.press('Enter');
      const submitBtn = easPage.locator('button[type="submit"]').first();
      if (await submitBtn.count()) await submitBtn.click().catch(() => {});
      await sleep(5000);
      await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await sleep(4000);
    } catch (err) {
      log('ERR', `Falha no auto-login eAssets: ${err.message}`);
    }
  }
}

/**
 * Coleta Rápida a cada 15s:
 * 1. Clica no botão p/ abrir o modal/menu de exportação JSON
 * 2. Seleciona 50 moedas (EASSETS_COIN_LIMIT)
 * 3. Clica no formato 'compacted' ou 'raw' (EASSETS_JSON_FORMAT)
 * 4. Clica em Copy / Copiar e envia direto para o Firebase!
 */
async function harvestEassetsPanelToCloud(easPage, networkState) {
  try {
    if (!easPage.url().includes('/panel')) {
      await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 22000 });
      await sleep(2500);
    }

    // Limpa buffer anterior antes do clique
    await easPage.evaluate(() => { window.__cloudCapturedClip = ''; });

    // Passo 1: Abre o botão do modal/menu de JSON caso ainda não esteja aberto na tela
    const openedMenu = await easPage.evaluate(() => {
      const openDialog = document.querySelector('[role="dialog"][data-state="open"], [data-slot="popover-content"][data-state="open"], [data-slot="dialog-content"]');
      if (openDialog && /json|raw|compact|copy|copiar|50/i.test(openDialog.innerText || '')) {
        return true;
      }

      const candidates = Array.from(document.querySelectorAll('button, [role="button"], a'));
      const exportTrigger = candidates.find((el) => {
        const txt = `${el.innerText || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        if (/timeline/i.test(txt)) return false;
        return /\bjson\b|export|ai\b|ia\b|copy data|copiar dados|llm|prompt/i.test(txt) ||
          Boolean(el.querySelector('.lucide-braces, .lucide-file-json, .lucide-sparkles, .lucide-bot, .lucide-download, .lucide-share'));
      });

      if (exportTrigger) {
        exportTrigger.click();
        return true;
      }
      return false;
    });

    if (openedMenu) {
      await sleep(380);
    }

    // Passos 2, 3 e 4 dentro do modal/popover aberto: Seleciona 50 moedas -> Tipo Raw ou Compacted -> Clica em Copiar!
    const clipPayload = await easPage.evaluate(async ({ targetLimit, targetFormat }) => {
      const setNativeInput = (inp, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(inp, String(val));
        else inp.value = String(val);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      };

      const scope =
        document.querySelector('[role="dialog"][data-state="open"], [data-slot="dialog-content"], [data-slot="popover-content"][data-state="open"]') ||
        document.body;

      const allClickables = Array.from(scope.querySelectorAll('button, [role="tab"], [role="radio"], [role="option"], label, [data-slot*="trigger"]'));

      // 2. Seleciona a opção de 50 moedas (botão "50" / "Top 50", select ou input numérico)
      const limitStr = String(targetLimit);
      const limitBtn = allClickables.find((el) => {
        const t = (el.innerText || el.textContent || '').trim();
        return t === limitStr ||
          new RegExp(`^top\\s*${limitStr}$|^${limitStr}\\s*(coins|symbols|moedas|ativos|rows)?$`, 'i').test(t);
      });

      if (limitBtn) {
        limitBtn.click();
        await new Promise((r) => setTimeout(r, 180));
      } else {
        const numInp = scope.querySelector('input[type="number"], input[name*="limit" i], input[placeholder*="50"]');
        if (numInp) {
          setNativeInput(numInp, limitStr);
          await new Promise((r) => setTimeout(r, 180));
        } else {
          const sel = scope.querySelector('select');
          if (sel && Array.from(sel.options).some((o) => o.value === limitStr || o.text.includes(limitStr))) {
            sel.value = Array.from(sel.options).find((o) => o.value === limitStr || o.text.includes(limitStr)).value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 180));
          }
        }
      }

      // 3. Seleciona o tipo 'compacted' (compact/rows) OU 'raw' (full/raw)
      const wantRaw = targetFormat === 'raw' || targetFormat === 'full';
      const formatRegex = wantRaw
        ? /\braw\b|\bfull\b|completo/i
        : /\bcompacted\b|\bcompact\b|\brows\b|compactado|resumido/i;

      const refreshedClickables = Array.from(scope.querySelectorAll('button, [role="tab"], [role="radio"], [role="option"], label'));
      const formatBtn = refreshedClickables.find((el) => {
        const t = `${el.innerText || ''} ${el.getAttribute('value') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        return t.length <= 32 && formatRegex.test(t);
      });

      if (formatBtn) {
        formatBtn.click();
        await new Promise((r) => setTimeout(r, 220));
      }

      // 4. Clica no botão de Copiar (Copy / Copiar JSON)
      const afterFormatClickables = Array.from(scope.querySelectorAll('button, [role="button"]'));
      const copyBtn = afterFormatClickables.find((el) => {
        const t = `${el.innerText || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        return /\bcopiar\b|\bcopy\b/i.test(t) || Boolean(el.querySelector('.lucide-copy, .lucide-clipboard'));
      });

      if (copyBtn) {
        copyBtn.click();
        await new Promise((r) => setTimeout(r, 420));
      }

      // Fallback direto: se o JSON também estiver visível em um <textarea> ou <pre><code> no modal, lê direto!
      if (!window.__cloudCapturedClip || window.__cloudCapturedClip.length < 60) {
        const previewBox = scope.querySelector('textarea, pre, code');
        const txt = previewBox ? (previewBox.value || previewBox.textContent || '').trim() : '';
        if (txt.startsWith('{') && txt.length > 60) {
          window.__cloudCapturedClip = txt;
        }
      }

      return window.__cloudCapturedClip || '';
    }, { targetLimit: EASSETS_COIN_LIMIT, targetFormat: EASSETS_JSON_FORMAT });

    // Fecha o modal com Escape para deixar a tabela respirando livre até o próximo ciclo de 15s
    await easPage.keyboard.press('Escape').catch(() => {});

    let dataObj = null;
    if (clipPayload && clipPayload.length > 80) {
      try { dataObj = JSON.parse(clipPayload); } catch (_) {}
    }
    if (!dataObj && networkState.latestPanelData) {
      dataObj = networkState.latestPanelData;
    }

    if (!dataObj || typeof dataObj !== 'object') {
      log('PANEL', 'Aguardando JSON de 50 moedas do eAssets (verifique login/sessão)...');
      return false;
    }

    const container = (dataObj.data && typeof dataObj.data === 'object' && !Array.isArray(dataObj.data))
      ? dataObj.data
      : (dataObj.symbols && typeof dataObj.symbols === 'object' && !Array.isArray(dataObj.symbols) ? dataObj.symbols : dataObj);

    // Garante trava estrita de no máximo 50 moedas (preservando sempre BTCUSDT para o Filtro Mestre!)
    const allEntries = Object.entries(container).filter(([k, v]) => {
      const s = normSym(k);
      return s && v && typeof v === 'object' && !['MANIFEST', 'META'].includes(k.toUpperCase());
    });

    const coinsClean = {};
    const btcEntry = allEntries.find(([k]) => normSym(k) === 'BTCUSDT');
    if (btcEntry) {
      coinsClean.BTCUSDT = btcEntry[1];
    }

    for (const [k, v] of allEntries) {
      if (Object.keys(coinsClean).length >= EASSETS_COIN_LIMIT) break;
      const sym = normSym(k);
      if (sym && !coinsClean[sym]) {
        coinsClean[sym] = v;
      }
    }

    const count = Object.keys(coinsClean).length;
    if (count === 0) return false;

    const standardized = {
      schema: 'encryptos.eassets.v1',
      source: `CloudCollector-15s-${EASSETS_JSON_FORMAT.toUpperCase()}`,
      format: EASSETS_JSON_FORMAT,
      limit: EASSETS_COIN_LIMIT,
      ts: Date.now(),
      updatedIso: new Date().toISOString(),
      coinCount: count,
      manifest: dataObj.manifest || undefined,
      data: coinsClean
    };

    // Envia pacote enxuto de 50 moedas + atualiza nós individuais em paralelo para leitura instantânea no site
    const coinsPatch = {};
    for (const [sym, coinData] of Object.entries(coinsClean)) {
      coinsPatch[sym] = { symbol: sym, ts: standardized.ts, data: coinData };
    }

    await Promise.all([
      fbRequest('standardized_latest', 'PUT', standardized),
      fbRequest('coins', 'PATCH', coinsPatch)
    ]);

    log('PANEL-15S', `⚡ ${count} moedas (${EASSETS_JSON_FORMAT}) enviadas p/ nuvem em tempo real!`);
    return true;
  } catch (err) {
    log('ERR', `Erro ao coletar Top ${EASSETS_COIN_LIMIT} eAssets: ${err.message}`);
    return false;
  }
}

/**
 * Executa exatamente o fluxo validado do Timeline:
 * 1. Abre /panel -> 2. Clica no botão Timeline (Radix) -> 3. Escolhe a moeda no combobox Radix ->
 * 4. Aguarda 15 segundos carregando -> 5. Rola p/ baixo lendo mais minutos -> 6. Envia ao Firebase!
 */
async function harvestEassetsTimelineToCloud(easPage, rawSymbol) {
  const cleanSym = normSym(rawSymbol);
  const baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');
  log('TIMELINE', `Iniciando coleta de 15s + rolagem p/ ${cleanSym}...`);

  try {
    if (!easPage.url().includes('/panel')) {
      await easPage.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 22000 });
      await sleep(3000);
    }

    // 1. Garante abertura do painel Timeline caso esteja fechado (botão Timeline Radix)
    await easPage.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button'));
      const tlBtn = btns.find((b) => /\btimeline\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-activity'));
      if (tlBtn && tlBtn.getAttribute('data-state') === 'closed') {
        tlBtn.click();
      }
    });
    await sleep(900);

    // 2. Abre o seletor Radix da moeda (button[data-slot="popover-trigger"] com chevrons-up-down / par USDT)
    const openedSelector = await easPage.evaluate((targetSym) => {
      const triggers = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'));
      const coinBtn = triggers.find((b) =>
        !/timeline/i.test(b.innerText || '') &&
        (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.innerText || '').trim()) || b.querySelector('.lucide-chevrons-up-down'))
      );
      if (!coinBtn) return { ok: false, alreadySelected: false };
      const curTxt = (coinBtn.innerText || '').trim().toUpperCase();
      if (curTxt === targetSym) return { ok: true, alreadySelected: true };
      coinBtn.click();
      return { ok: true, alreadySelected: false };
    }, cleanSym);

    if (openedSelector.ok && !openedSelector.alreadySelected) {
      await sleep(550);
      const searchInput = easPage.locator('input[data-slot="command-input"], input[cmdk-input], [role="dialog"] input').first();
      if (await searchInput.count()) {
        await searchInput.fill('');
        await sleep(100);
        await searchInput.fill(cleanSym);
        await sleep(650);

        const optionItem = easPage.locator('[data-slot="command-item"], [cmdk-item], [role="option"]')
          .filter({ hasText: new RegExp(`^${cleanSym}\\b|^${baseCoin}\\b`, 'i') })
          .first();

        if (await optionItem.count()) {
          await optionItem.click();
        } else {
          await searchInput.press('Enter');
        }
      }
    }

    // 3. Aguarda os 15 segundos completos carregando os dados reais da moeda selecionada
    log('TIMELINE', `Aguardando ${TIMELINE_WAIT_MS / 1000}s para hidratar linhas de ${cleanSym}...`);
    await sleep(TIMELINE_WAIT_MS);

    // 4. Extrai e rola a lista para baixo colhendo histórico adicional de 1m (inclusive Range R4/R5)
    const rows = await easPage.evaluate(async (dtPattern) => {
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

      const detectEma = (el) => {
        const txt = (el.innerText || '').trim();
        if (/[⌃^▲↑]/.test(txt)) return 1;
        if (/[⌄∨▼↓]/.test(txt)) return -1;
        const svgs = Array.from(el.querySelectorAll('svg'));
        for (const s of svgs) {
          const col = (s.getAttribute('stroke') || window.getComputedStyle(s).color || '').toLowerCase();
          if (/16,\s*185,\s*129|34,\s*211,\s*238|#10b981|#22c55e|green|emerald/.test(col)) return 1;
          if (/239,\s*68,\s*68|244,\s*63,\s*94|#ef4444|#f43f5e|red|rose/.test(col)) return -1;
        }
        return 0;
      };

      const detectRange = (el) => {
        const nodes = [el, ...Array.from(el.querySelectorAll('span, div, i'))];
        for (const n of nodes) {
          if (n !== el && (n.innerText || '').trim().length > 2) continue;
          const w = n.offsetWidth || 0;
          const h = n.offsetHeight || 0;
          if (w >= 4 && w <= 24 && h >= 4 && h <= 24) {
            const mix = `${window.getComputedStyle(n).backgroundColor || ''} ${n.className || ''}`.toLowerCase();
            if (/239,\s*68,\s*68|244,\s*63,\s*94|red|rose/.test(mix)) return 5;
            if (/249,\s*115,\s*22|251,\s*146,\s*60|245,\s*158,\s*11|orange|amber/.test(mix)) return 4;
            if (/250,\s*204,\s*21|234,\s*179,\s*8|yellow/.test(mix)) return 3;
          }
        }
        return 0;
      };

      const scanOnce = () => {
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
          const tokens = after
            .replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ')
            .replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ')
            .split(/\s+/)
            .filter((tk) => tk && tk !== '-');

          const nums = tokens.map((tk) => ({ raw: tk, val: parseShort(tk) })).filter((x) => Number.isFinite(x.val));
          if (nums.length < 6 || nums[0].val <= 0) continue;

          const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
          const off = hasLvl ? 1 : 0;

          mapByTime.set(tsSec, {
            time: tsSec,
            dt: dtStr,
            price: nums[0].val,
            chgPct: Number.isFinite(chgPct) ? chgPct : 0,
            emaDir: detectEma(rowEl),
            trades: nums[1]?.val ?? 0,
            trdLvl: hasLvl ? nums[2].val : 0,
            trdMin: nums[2 + off]?.val ?? 0,
            tps: nums[3 + off]?.val ?? 0,
            rsi: nums[4 + off]?.val ?? 50,
            exp: nums[5 + off]?.val ?? 0,
            expBtc: nums[6 + off]?.val ?? 0,
            rangeLvl: detectRange(rowEl)
          });
        }
      };

      scanOnce();

      // Localiza o container rolável da lista Timeline e desce 14 passos colhendo mais histórico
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

      const startTop = scroller.scrollTop;
      for (let step = 0; step < 14; step++) {
        scroller.scrollTop += Math.max(260, Math.floor((scroller.clientHeight || 500) * 0.8));
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 260));
        scanOnce();
      }
      scroller.scrollTop = startTop;

      return Array.from(mapByTime.values()).sort((a, b) => a.time - b.time).slice(-240);
    }, DT_REGEX.source);

    if (!Array.isArray(rows) || !rows.length) {
      log('WARN', `Nenhuma linha de Timeline encontrada para ${cleanSym}.`);
      return null;
    }

    const pack = {
      __timeline: true,
      symbol: cleanSym,
      count: rows.length,
      ts: Date.now(),
      updatedIso: new Date().toISOString(),
      source: 'CloudCollector-24x7',
      rows
    };

    await fbRequest(`timelines/${cleanSym}`, 'PUT', pack);
    log('TL-CLOUD', `Timeline ${cleanSym} gravado na nuvem (${rows.length} minutos)!`);
    return pack;
  } catch (err) {
    log('ERR', `Erro no Timeline ${cleanSym}: ${err.message}`);
    return null;
  }
}

/* =========================================================================
 * 5. ORQUESTRADOR 24/7 (FILA DO IPHONE EM TEMPO REAL + LOOP CONTÍNUO)
 * ========================================================================= */
async function main() {
  log('BOOT', `Iniciando Coletor Real-Time (${PANEL_LOOP_MS / 1000}s | ${EASSETS_COIN_LIMIT} moedas | ${EASSETS_JSON_FORMAT}) -> ${FIREBASE_DB_URL}`);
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

  const easPage = await context.newPage();
  const cgPage = await context.newPage();

  const networkState = { latestPanelData: null };
  easPage.on('response', async (res) => {
    try {
      const ct = res.headers()['content-type'] || '';
      if (!ct.includes('json')) return;
      const txt = await res.text();
      if (txt.length > 300 && (txt.includes('"trades_second') || txt.includes('"exp_btc') || txt.includes('"lsr_trend'))) {
        networkState.latestPanelData = JSON.parse(txt);
      }
    } catch (_) {}
  });

  try {
    await fbRequest('collector_heartbeat', 'PUT', {
      status: 'ONLINE',
      mode: `${EASSETS_COIN_LIMIT}_COINS_${EASSETS_JSON_FORMAT.toUpperCase()}_15S`,
      startedAt: Date.now(),
      watchlist: WATCHLIST_COINS
    });

    await ensureEassetsAuthenticated(context, easPage);

    let lastPanelSync = 0;
    let lastLiqSync = 0;
    let liqBusy = false;
    let watchIdx = 0;
    let lastHandledQueueId = '';

    while (Date.now() < deadlineMs) {
      // A. PRIORIDADE MÁXIMA: Pedido instantâneo de Timeline + Liquidez vindo do seu iPhone
      const queueReq = await fbRequest('remote_queue', 'GET');
      if (
        queueReq &&
        queueReq.symbol &&
        queueReq.status === 'PENDING' &&
        queueReq.id !== lastHandledQueueId &&
        Date.now() - Number(queueReq.ts || 0) < 120000
      ) {
        lastHandledQueueId = queueReq.id;
        const targetSym = normSym(queueReq.symbol);
        log('QUEUE-IPHONE', `Pedido prioritário recebido do iPhone: ${targetSym}!`);

        await fbRequest('remote_queue', 'PATCH', { status: 'PROCESSING', startedAt: Date.now() });

        await Promise.all([
          harvestEassetsTimelineToCloud(easPage, targetSym),
          harvest5ExAndCoinglassLiquidity(targetSym, cgPage)
        ]);

        await fbRequest('remote_queue', 'PATCH', { status: 'DONE', completedAt: Date.now() });
        lastPanelSync = 0; // Força atualizar as 50 moedas logo em seguida
      }

      // B. LOOP EM TEMPO REAL A CADA 15 SEGUNDOS (50 Moedas + Compacted/Raw + Copy)
      if (Date.now() - lastPanelSync >= PANEL_LOOP_MS) {
        lastPanelSync = Date.now();
        await harvestEassetsPanelToCloud(easPage, networkState);
        fbRequest('collector_heartbeat', 'PUT', {
          status: 'ONLINE',
          ts: Date.now(),
          intervalSec: PANEL_LOOP_MS / 1000,
          limit: EASSETS_COIN_LIMIT,
          format: EASSETS_JSON_FORMAT
        }).catch(() => {});
      }

      // C. LIQUIDEZ 5-EX + COINGLASS EM PARALELO (NÃO ATRASA O LOOP DE 15s DO PAINEL!)
      if (!liqBusy && Date.now() - lastLiqSync >= LIQ_ROTATION_MS) {
        lastLiqSync = Date.now();
        const nextWatchSym = WATCHLIST_COINS[watchIdx % WATCHLIST_COINS.length];
        watchIdx++;
        liqBusy = true;
        harvest5ExAndCoinglassLiquidity(nextWatchSym, cgPage)
          .catch(() => {})
          .finally(() => { liqBusy = false; });
      }

      await sleep(QUEUE_POLL_MS);
    }

    log('EXIT', 'Ciclo programado concluído com sucesso; pronto para renovação automática.');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
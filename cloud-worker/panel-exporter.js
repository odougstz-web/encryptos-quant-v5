'use strict';

function createPanelExporter({ EASSETS_PANEL_URL, EASSETS_JSON_FORMAT, EASSETS_CANDLES_LIMIT, WANT_ALL_COINS, TARGET_COIN_LIMIT, sleep, log }) {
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
    const observedAt = Date.now();
    const status = res.status(), u = res.url();
    if (/\.(png|jpg|jpeg|gif|svg|woff2?|ttf|css|ico)(\?|$)/i.test(u)) return;
    if ((u.includes('auth') || u.includes('login') || u.includes('token') || u.includes('supabase')) && status >= 400) {
      netStats.lastAuthErr = `HTTP ${status} em ${u.split('?')[0].slice(-65)}`;
    }
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (status === 200 && ct.includes('application/json') && u.includes('eassets')) {
      try {
        const txt = await res.text();
        if (txt && txt.length > 400 && txt.includes('USDT') && observedAt>=(netStats.latestNetworkObservedAt||0)) {
          netStats.latestNetworkJson = txt;
          netStats.latestNetworkObservedAt = observedAt;
        }
      } catch (_) {}
    }
  });
}

let asideLoggedOnce = false;
let exporterConfigured = false;

async function triggerPanelJsonModalAndCapture(easPage, netStats) {
  const captureStartedAt=Date.now();
  await easPage.evaluate(() => { window.__cloudCapturedJson = ''; window.__cloudCaptureVia = ''; window.__cloudLatestApiJson = ''; });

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
    if (openAside && openAside.querySelector('button[title="Copy to clipboard"]')) return 'already-open';

    const btns = Array.from(document.querySelectorAll('button[title="Export for AI"], button[data-slot="button"], button, [role="button"]'));
    const expBtn = document.querySelector('button[title="Export for AI"]') ||
      btns.find((b) => /export\s*for\s*ai/i.test(`${b.title || ''} ${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`)) ||
      btns.find((b) => /lucide-braces|lucide-file-json|lucide-code/i.test(b.innerHTML || ''));
    if (!expBtn) return false;
    fire(expBtn);
    return 'opened';
  });

  if (opened) {
    if (opened === 'opened') await sleep(650);

    // Depois da primeira configuração, reaproveita o drawer e aciona somente a cópia.
    if (opened === 'already-open' && exporterConfigured) {
      const copiedFast = await easPage.evaluate(() => {
        const fire = (el) => {
          if (!el) return;
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
          el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          el.click();
        };
        const aside = Array.from(document.querySelectorAll('aside, [role="dialog"], [data-slot*="sheet"], [data-slot*="drawer"]')).find((a) =>
          /copy to clipboard|export for ai|compacted|rows/i.test(`${a.innerText || ''} ${a.innerHTML || ''}`)
        );
        const copyBtn = aside?.querySelector('button[title="Copy to clipboard"]') ||
          Array.from(aside?.querySelectorAll('button') || []).find((b) =>
            /copy\s*to\s*clipboard/i.test(b.title || '') || /^copy(\s+json)?$/i.test((b.innerText || '').trim())
          );
        if (!copyBtn) return false;
        fire(copyBtn);
        return true;
      });
      if (copiedFast) await sleep(150);
      else exporterConfigured = false;
    }

    let info = null;
    if (!exporterConfigured || opened === 'opened') {
      info = await easPage.evaluate(async ({ wantAll, targetLimit, jsonFormat, candlesLimit }) => {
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

      exporterConfigured = Boolean(info?.copied);
    }

    if (info && !asideLoggedOnce) {
      asideLoggedOnce = true;
      log('ASIDE-500', `Seleção de moedas executada (${info.limitVia})`);
    }
  }

  for (let i = 0; i < 6; i++) {
    const cap = await easPage.evaluate(() => ({ raw: window.__cloudCapturedJson || '', via: window.__cloudCaptureVia || '' }));
    if (cap.raw && cap.raw.length > 80) return cap;
    await sleep(100);
  }
  const apiFb = await easPage.evaluate(() => window.__cloudLatestApiJson || '');
  if (apiFb && apiFb.length > 80) return { raw: apiFb, via: 'API_INTERCEPT' };
  if (netStats.latestNetworkJson?.length > 80 && netStats.latestNetworkObservedAt>=captureStartedAt) return { raw: netStats.latestNetworkJson, via: 'CDP_NET' };
  return { raw: '', via: '' };
}

  return { attachEassetsCaptureHooks, attachPageDiagnostics, triggerPanelJsonModalAndCapture };
}

module.exports = { createPanelExporter };

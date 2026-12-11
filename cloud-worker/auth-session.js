'use strict';

// Fluxo de autenticação e hidratação do collector v4.9 (aa52c93).
// Recebe a configuração e os utilitários do processo que o utiliza.
function createAuthSession({
  EASSETS_EMAIL, EASSETS_PASSWORD, EASSETS_COOKIES_JSON,
  EASSETS_PANEL_URL, EASSETS_LOGIN_URL, INITIAL_HYDRATION_SEC, sleep, log
}) {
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

  return { loginAndHydratePanelOnce, wakeUpPanelGridAndDismissPopups };
}

module.exports = { createAuthSession };

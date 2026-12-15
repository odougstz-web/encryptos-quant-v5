/**
 * ENCRYPTOS QUANT v5 — ROBÔ TESTADOR E2E COMPLETO (NAVEGADOR REAL PLAYWRIGHT)
 * Arquivo: tests/e2e-full-app-audit.js
 * Execução: node tests/e2e-full-app-audit.js
 *
 * O que este robô faz usando o aplicativo exatamente como um usuário real:
 *  1. Sobe um servidor HTTP local servindo todo o repositório e intercepta escritas externas
 *     (modo somente-leitura no Firebase/Telegram para nunca sujar suas posições reais).
 *  2. Abre um navegador Chromium REAL em dois modos:
 *     - iPhone 14 Pro / Safari Mobile (390x844, touch)
 *     - Desktop Full HD (1440x900)
 *  3. Entra em TODAS as páginas do app (index.html, desk.html, chart.html, backtest.html,
 *     signals-db.html e mobile.html), clica nos botões reais, troca timeframes, abre modais,
 *     aciona "Ler com IA", "Paper Trade 24/7" e "Simular", e captura:
 *     - Erros JavaScript ocultos (ReferenceError, TypeError, SyntaxError, Promise rejeitada);
 *     - Arquivos .js / .css dando 404 Not Found;
 *     - Gráficos TradingView em branco / sem canvas renderizado;
 *     - Variáveis globais ausentes (EncryptosBacktestEngine, EncryptosSuperMotor, CloudSync);
 *     - Saúde ao vivo dos nós do Firebase (idade do snapshot eAssets, estado do Bot 24/7) e suíte unitária.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const PAGES_TO_TEST = [
  { file: 'index.html', name: 'Tela Principal (index.html)', expectsChart: false },
  { file: 'desk.html', name: 'Perp Desk (desk.html)', expectsChart: true },
  { file: 'chart.html?symbol=SOLUSDT&tf=15m', name: 'Supergráfico Pro (chart.html)', expectsChart: true },
  { file: 'backtest.html', name: 'Laboratório Backtest & Paper 24/7 (backtest.html)', expectsChart: false },
  { file: 'signals-db.html', name: 'Banco de Sinais 16D (signals-db.html)', expectsChart: false },
  { file: 'mobile.html', name: 'Workstation iPhone (mobile.html)', expectsChart: false }
];

/* Gera 160 candles realistas caso a API fapi.binance.com retorne bloqueio HTTP 451 nos EUA */
function buildFallbackBinanceKlines(count = 160, startPx = 142.5) {
  const nowSec = Math.floor(Date.now() / 1000);
  const tfSec = 900;
  const startSec = nowSec - count * tfSec;
  const rows = [];
  let px = startPx;
  for (let i = 0; i < count; i++) {
    const tMs = (startSec + i * tfSec) * 1000;
    const drift = i > 110 ? startPx * 0.0022 : startPx * 0.0002;
    const wave = Math.sin(i * 0.42) * startPx * 0.004;
    const o = px;
    const c = Math.max(startPx * 0.4, o + drift + wave * 0.4);
    const h = Math.max(o, c) + Math.abs(wave) * 0.65 + startPx * 0.0015;
    const l = Math.min(o, c) - Math.abs(wave) * 0.55 - startPx * 0.0012;
    const v = 12000 + (i % 9) * 1850 + (i > 120 ? 9500 : 0);
    const tb = v * (c >= o ? 0.58 : 0.43);
    rows.push([
      tMs, o.toFixed(4), h.toFixed(4), l.toFixed(4), c.toFixed(4),
      v.toFixed(2), tMs + 899999, (v * c).toFixed(2), 420, tb.toFixed(2), '0', '0'
    ]);
    px = c;
  }
  return rows;
}

/* =========================================================================
 * 1. SERVIDOR HTTP ESTÁTICO LOCAL DO REPOSITÓRIO
 * ========================================================================= */
function startLocalStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const cleanUrl = decodeURIComponent(String(req.url || '/').split('?')[0].split('#')[0]);
        const relPath = cleanUrl === '/' ? '/index.html' : cleanUrl;
        const safePath = path.normalize(path.join(ROOT_DIR, relPath));

        if (!safePath.startsWith(ROOT_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`404 Not Found: ${relPath}`);
          return;
        }

        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(safePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err && err.message || err));
      }
    });

    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

/* =========================================================================
 * 2. AUDITORIA DOS NÓS REAIS DO FIREBASE & SUÍTE UNITÁRIA (tests/*.test.cjs)
 * ========================================================================= */
async function checkFirebaseHealth() {
  const out = { reachable: false, coinsCount: 0, ageSec: -1, openPositions: 0, botVersion: '--', notes: [] };
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  try {
    const [stdRes, stRes, cfgRes] = await Promise.all([
      fetch(`${FIREBASE_DB_URL}/encryptos_v5/standardized_latest.json${authQ}`),
      fetch(`${FIREBASE_DB_URL}/encryptos_v5/telegram_cloud_state.json${authQ}`),
      fetch(`${FIREBASE_DB_URL}/encryptos_v5/telegram_cloud_config.json${authQ}`)
    ]);

    if (stdRes.ok) {
      out.reachable = true;
      const std = await stdRes.json();
      if (std && typeof std === 'object') {
        const directCnt = std.coins ? Object.keys(std.coins).length : 0;
        const matCnt = (std.matrix && std.matrix.rows) ? Object.keys(std.matrix.rows).length : 0;
        out.coinsCount = Math.max(directCnt, matCnt);
        const ts = Number(std.ts || std.updatedAt || std.timestamp || 0);
        if (ts > 0) out.ageSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
      }
    } else {
      out.notes.push(`Firebase standardized_latest retornou HTTP ${stdRes.status}`);
    }

    if (stRes.ok) {
      const st = await stRes.json();
      if (st && typeof st === 'object') {
        out.openPositions = st.watching ? Object.keys(st.watching).length : 0;
        out.botVersion = st.notifierVersion || 'legado';
      }
    }

    if (cfgRes.ok) {
      const cfg = await cfgRes.json();
      if (cfg && cfg.paused === true) {
        out.notes.push('ATENÇÃO: O Bot 24/7 está marcado como PAUSADO em telegram_cloud_config!');
      }
    }

    if (out.coinsCount === 0) {
      out.notes.push('standardized_latest está VAZIO (coletor não gravou moedas).');
    } else if (out.ageSec > 300) {
      out.notes.push(`Snapshot do eAssets no Firebase está atrasado há ${Math.round(out.ageSec / 60)} min (verifique se o workflow Encryptos Cloud Collector está rodando).`);
    }
  } catch (err) {
    out.notes.push(`Falha ao consultar Firebase: ${err.message}`);
  }
  return out;
}

function runUnitTestsSuite() {
  const testFiles = fs.existsSync(__dirname)
    ? fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.cjs')).map((f) => path.join(__dirname, f))
    : [];
  if (!testFiles.length) return { ok: true, summary: 'Nenhum .test.cjs encontrado' };

  try {
    execFileSync(process.execPath, ['--test', ...testFiles], { stdio: 'pipe', timeout: 25000 });
    return { ok: true, summary: `${testFiles.length}/${testFiles.length} suítes .test.cjs aprovadas` };
  } catch (err) {
    const stderr = String((err.stdout || '') + '\n' + (err.stderr || '')).trim().slice(0, 600);
    return { ok: false, summary: `Falha em teste unitário:\n${stderr}` };
  }
}

/* =========================================================================
 * 3. CLIQUES E INTERAÇÕES REAIS POR PÁGINA NO CHROMIUM
 * ========================================================================= */
async function clickIfVisible(page, selector, label, actionsLog) {
  try {
    const loc = page.locator(selector).first();
    if (await loc.count() > 0 && await loc.isVisible()) {
      await loc.click({ timeout: 2500 });
      await page.waitForTimeout(380);
      actionsLog.push(`Clicou: ${label}`);
      return true;
    }
  } catch (err) {
    actionsLog.push(`Falha ao clicar ${label}: ${String(err.message).split('\n')[0]}`);
  }
  return false;
}

async function exercisePageInteractions(page, pageSpec, actionsLog, issues) {
  const baseFile = pageSpec.file.split('?')[0];

  /* Checa se o body renderizou conteúdo visível */
  const domHealth = await page.evaluate(() => {
    const bodyText = (document.body && document.body.innerText || '').trim();
    const canvases = Array.from(document.querySelectorAll('canvas'));
    const validCanvases = canvases.filter((c) => c.clientWidth > 60 && c.clientHeight > 40).length;
    const headersCount = document.querySelectorAll('body > header').length;
    return {
      textLen: bodyText.length,
      totalCanvases: canvases.length,
      validCanvases,
      headersCount,
      globals: {
        LightweightCharts: Boolean(window.LightweightCharts),
        BacktestEngine: Boolean(window.EncryptosBacktestEngine),
        SuperMotor: Boolean(window.EncryptosSuperMotor),
        CloudSync: Boolean(window.EncryptosCloudSync)
      }
    };
  });

  if (domHealth.textLen < 30 && baseFile !== 'mobile.html') {
    issues.push('Tela renderizou quase vazia (texto visível < 30 caracteres).');
  }

  /* Interações específicas de cada página */
  if (baseFile === 'index.html' || baseFile === 'desk.html') {
    await clickIfVisible(page, '[data-tf="5m"]', 'Timeframe 5m', actionsLog);
    await clickIfVisible(page, '[data-tf="15m"]', 'Timeframe 15m', actionsLog);
    await clickIfVisible(page, '#btnCfg', 'Abrir Modal Config', actionsLog);
    await clickIfVisible(page, '#btnCloseCfg', 'Fechar Modal Config', actionsLog);
  }

  if (baseFile === 'chart.html') {
    if (!domHealth.globals.LightweightCharts) {
      issues.push('Biblioteca LightweightCharts não carregou no chart.html.');
    }
    if (domHealth.validCanvases === 0) {
      issues.push('Nenhum <canvas> de gráfico visível (>60x40px) encontrado no chart.html!');
    }
    await clickIfVisible(page, '#btn-ai-read, #btn-read-ai, button:has-text("Ler com IA"), button:has-text("Ler IA")', 'Botão Ler com IA', actionsLog);
    await page.waitForTimeout(650);
    await clickIfVisible(page, '[data-tf="5m"], button:has-text("5m")', 'Trocar p/ 5m no Gráfico', actionsLog);
    await page.waitForTimeout(450);
  }

  if (baseFile === 'backtest.html') {
    if (!domHealth.globals.BacktestEngine) {
      issues.push('window.EncryptosBacktestEngine não está disponível no backtest.html!');
    } else {
      /* Executa 1 simulação real dentro do motor do navegador para validar zero crash */
      const simCheck = await page.evaluate(() => {
        try {
          const now = Math.floor(Date.now() / 1000);
          const candles = Array.from({ length: 95 }, (_, i) => ({
            time: now - (95 - i) * 900,
            open: 10 + i * 0.02,
            high: 10.15 + i * 0.02,
            low: 9.88 + i * 0.02,
            close: 10.08 + i * 0.02,
            volume: 5000 + i * 40
          }));
          const r = window.EncryptosBacktestEngine.runFullOptimization({ symbol: 'SOLUSDT', tf: '15m', candles });
          return {
            ok: Boolean(r && typeof r === 'object'),
            featuresMatch: !r || !r.features || r.features.length === candles.length,
            featLen: r && r.features ? r.features.length : -1,
            candlesLen: candles.length
          };
        } catch (e) {
          return { ok: false, err: e.message };
        }
      });
      if (!simCheck.ok) {
        issues.push(`Falha ao rodar runFullOptimization no navegador: ${simCheck.err || 'retorno vazio'}`);
      } else if (!simCheck.featuresMatch) {
        issues.push(`Desalinhamento de velas: candles=${simCheck.candlesLen} vs features=${simCheck.featLen}`);
      } else {
        actionsLog.push('Simulou 95 velas na Engine do navegador OK');
      }
    }

    const openedPaper = await clickIfVisible(page, '#eq-tgp-tab-paper', 'Abrir Aba Paper Trade 24/7', actionsLog);
    if (openedPaper) {
      await clickIfVisible(page, '[data-tgp-sub="blackbox"]', 'Sub-aba Caixa-Preta Vela Fechada', actionsLog);
      await clickIfVisible(page, '#btnTgpBackBt', 'Voltar à Simulação', actionsLog);
    }
  }

  if (baseFile === 'signals-db.html') {
    await clickIfVisible(page, '#btn-th-signals-hdr, #btn-th-signals-fab', 'Abrir Coletor TOP Sinais', actionsLog);
    await clickIfVisible(page, '#eq-th-close-btn', 'Fechar Coletor TOP Sinais', actionsLog);
  }

  if (baseFile === 'mobile.html') {
    const framesCount = await page.locator('iframe').count();
    if (framesCount === 0) {
      issues.push('mobile.html não montou os iframes das abas.');
    } else {
      actionsLog.push(`${framesCount} iframe(s) verificados no shell mobile`);
    }
  }

  /* Recheca canvas após interações caso a página espere gráfico */
  if (pageSpec.expectsChart) {
    const postCanvas = await page.evaluate(() =>
      Array.from(document.querySelectorAll('canvas')).filter((c) => c.clientWidth > 60 && c.clientHeight > 40).length
    );
    if (postCanvas === 0) {
      issues.push(`Gráfico não desenhou canvas visível em ${baseFile}.`);
    } else {
      actionsLog.push(`Canvas gráfico ativo (${postCanvas} camada(s))`);
    }
  }
}

async function auditSinglePage(browser, pageSpec, viewportCfg) {
  const baseFile = pageSpec.file.split('?')[0];
  if (!fs.existsSync(path.join(ROOT_DIR, baseFile))) {
    return {
      page: pageSpec.name,
      viewport: viewportCfg.label,
      skipped: true,
      ok: true,
      jsErrors: [],
      missingAssets: [],
      issues: [],
      actions: ['Arquivo não existe nesta branch (ignorado)']
    };
  }

  const context = await browser.newContext({
    viewport: { width: viewportCfg.width, height: viewportCfg.height },
    isMobile: viewportCfg.isMobile,
    hasTouch: viewportCfg.isMobile
  });

  const page = await context.newPage();
  const jsErrors = [];
  const missingAssets = [];
  const issues = [];
  const actions = [];

  /* Interceptador seguro: protege Firebase/Telegram contra escrita de teste e evita falso erro HTTP 451 dos EUA */
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method().toUpperCase();

    if ((url.includes('firebaseio.com') || url.includes('firebasedatabase.app') || url.includes('api.telegram.org')) && method !== 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, e2eReadOnly: true })
      });
      return;
    }

    if (url.includes('fapi.binance.com/fapi/v1/klines')) {
      try {
        const real = await route.fetch({ timeout: 4000 });
        if (real.status() === 200) {
          await route.fulfill({ response: real });
          return;
        }
      } catch (_) {}
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildFallbackBinanceKlines(160, 142.5))
      });
      return;
    }

    await route.continue();
  });

  page.on('pageerror', (err) => {
    jsErrors.push(String(err && err.stack ? err.stack.split('\n').slice(0, 2).join(' ') : err));
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!/favicon\.ico|ERR_BLOCKED_BY_CLIENT|WebSocket/i.test(txt)) {
        jsErrors.push(`console.error: ${txt.slice(0, 220)}`);
      }
    }
  });

  page.on('response', (res) => {
    const u = res.url();
    if (u.startsWith(BASE_URL) && res.status() >= 400 && !u.endsWith('favicon.ico')) {
      missingAssets.push(`HTTP ${res.status()}: ${u.replace(BASE_URL, '')}`);
    }
  });

  try {
    await page.goto(`${BASE_URL}/${pageSpec.file}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(1800);
    await exercisePageInteractions(page, pageSpec, actions, issues);
  } catch (err) {
    issues.push(`Falha ao carregar página: ${err.message}`);
  } finally {
    await context.close();
  }

  const ok = jsErrors.length === 0 && missingAssets.length === 0 && issues.length === 0;
  return {
    page: pageSpec.name,
    viewport: viewportCfg.label,
    skipped: false,
    ok,
    jsErrors,
    missingAssets,
    issues,
    actions
  };
}

/* =========================================================================
 * 4. ORQUESTRADOR PRINCIPAL & RELATÓRIO MARKDOWN (GITHUB SUMMARY + CHAT)
 * ========================================================================= */
async function main() {
  const t0 = Date.now();
  console.log('================================================================');
  console.log('ENCRYPTOS QUANT v5 — AUDITORIA E2E EM NAVEGADOR REAL (PLAYWRIGHT)');
  console.log('================================================================');

  const [fbHealth, unitRes, server] = await Promise.all([
    checkFirebaseHealth(),
    Promise.resolve(runUnitTestsSuite()),
    startLocalStaticServer()
  ]);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const viewports = [
    { label: 'iPhone (390x844)', width: 390, height: 844, isMobile: true },
    { label: 'Desktop (1440x900)', width: 1440, height: 900, isMobile: false }
  ];

  const results = [];
  try {
    for (const vp of viewports) {
      for (const spec of PAGES_TO_TEST) {
        const res = await auditSinglePage(browser, spec, vp);
        results.push(res);
        const icon = res.skipped ? '⚪' : (res.ok ? '✅' : '❌');
        console.log(`${icon} [${vp.label}] ${spec.name}`);
        for (const e of res.jsErrors) console.log(`   ❌ JS Error: ${e}`);
        for (const m of res.missingAssets) console.log(`   ⚠️ Arquivo 404: ${m}`);
        for (const i of res.issues) console.log(`   ❌ Problema UI: ${i}`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  const failedPages = results.filter((r) => !r.ok);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  const allOk = failedPages.length === 0 && unitRes.ok;

  const md = [];
  md.push(`## ${allOk ? '✅ App Inteiro Aprovado no Teste Real E2E' : '❌ Problemas Encontrados pelo Robô Testador E2E'} (${elapsedSec}s)`);
  md.push('');
  md.push(`- **Firebase Ao Vivo:** ${fbHealth.reachable ? 'Conectado' : 'Sem resposta'} · **Moedas eAssets:** \`${fbHealth.coinsCount}\` · **Idade Snapshot:** \`${fbHealth.ageSec >= 0 ? fbHealth.ageSec + 's' : 'N/D'}\` · **Posições 24/7:** \`${fbHealth.openPositions}\` · **Bot:** \`v${fbHealth.botVersion}\``);
  for (const n of fbHealth.notes) md.push(`- ⚠️ **Aviso Nuvem:** ${n}`);
  md.push(`- **Suíte Unitária (\`tests/*.test.cjs\`):** ${unitRes.ok ? '✅' : '❌'} ${unitRes.summary}`);
  md.push('');
  md.push('| Dispositivo | Página Testada | Status | Cliques / Verificações | Erros / 404 |');
  md.push('| :--- | :--- | :---: | :--- | :--- |');

  for (const r of results) {
    const st = r.skipped ? '⚪ N/A' : (r.ok ? '✅ OK' : '❌ FALHOU');
    const acts = r.actions.slice(0, 3).join(' · ') || '--';
    const errs = [...r.jsErrors, ...r.missingAssets, ...r.issues].join(' ; ') || 'Zero erros';
    md.push(`| ${r.viewport} | **${r.page}** | ${st} | ${acts.replace(/\|/g, '/')} | ${errs.replace(/\|/g, '/')} |`);
  }

  const reportMarkdown = md.join('\n');
  console.log('\n' + reportMarkdown + '\n');

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, reportMarkdown + '\n', 'utf8');
  }

  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  console.error('[E2E-FATAL]', err);
  process.exit(1);
});
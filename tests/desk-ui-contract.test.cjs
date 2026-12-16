'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const deskPath = path.join(__dirname, '..', 'desk.html');
const html = fs.readFileSync(deskPath, 'utf8');

function getBetween(source, start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, 'Missing section start: ' + start);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, 'Missing section end: ' + end);
  return source.slice(a, b);
}

test('desk keeps unique DOM IDs and all literal $id references resolve', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'Duplicate HTML IDs detected');

  const idSet = new Set(ids);
  const refs = [...html.matchAll(/\$id\(['"]([^'"]+)['"]\)/g)].map(match => match[1]);
  const missing = [...new Set(refs.filter(id => !idSet.has(id)))];
  assert.deepEqual(missing, [], 'JavaScript references missing HTML IDs');
});

test('saving preferences does not overwrite operational bot flags', () => {
  const saveFn = getBetween(html, 'async function saveCfg(extra){', 'async function sendCmd');
  const saveHandler = getBetween(html, "$id('btnSaveCfg').onclick", "$id('btnCloseAll').onclick");

  assert.match(saveFn, /explicitOperationalChange/);
  assert.match(saveFn, /delete writeCfg\.paused/);
  assert.match(saveFn, /delete writeCfg\.enabled/);
  assert.match(saveFn, /delete writeCfg\.botActive/);
  assert.match(saveFn, /fbPatchChecked\('telegram_cloud_config',writeCfg\)/);
  assert.match(saveHandler, /saveCfg\(\)/);
  assert.doesNotMatch(saveHandler, /paused\s*:\s*false/);
  assert.match(html, /Salvar preferências não liga, pausa ou reativa o Bot/);
});

test('bulk monitoring removal is confirmed and not described as exchange execution', () => {
  const handler = getBetween(html, "$id('btnCloseAll').onclick", "$id('symForm').onsubmit");
  assert.match(handler, /window\.confirm\(/);
  assert.match(handler, /sendCmd\('CLOSE_ALL'\)/);
  assert.match(handler, /NÃO envia ordens de fechamento à corretora/);
  assert.ok(handler.indexOf('window.confirm') < handler.indexOf("sendCmd('CLOSE_ALL')"));
});

test('premium responsive breakpoints and live connection feedback remain present', () => {
  assert.match(html, /max-width:760px/);
  assert.match(html, /max-width:420px/);
  assert.match(html, /min-width:1100px/);
  assert.match(html, /id="marketConn"/);
  assert.match(html, /id="cloudConn"/);
  assert.match(html, /id="lqWsStatus"/);
  assert.match(html, /'degraded'/);
});

test('existing market, strategy and ML modules remain loaded', () => {
  const dependencies = [
    './js/ml/feature-vec16.js',
    './js/ml/pattern-scorer.js',
    './js/market/indicators.js',
    './js/market/market-feeds.js',
    './js/market/feature-matrix.js',
    './js/strategy/surf-exit.js',
    './js/strategy/wyckoff-catalog.js',
    './js/strategy/adaptive-leverage-risk.js',
    './js/strategy/institutional-trap-engine.js',
    './js/strategy/backtest-engine.js',
    './js/strategy/fractal-mtf-engine.js',
    './js/core/engine-control-config.js',
    './js/strategy/phases-f1-f6.js',
    './js/strategy/btc-regime-bots.js',
    './js/ui/forca-btc-lenses.js',
    './js/ui/curadoria-c1c3.js'
  ];
  for (const dependency of dependencies) {
    assert.ok(html.includes('src="' + dependency), 'Missing dependency: ' + dependency);
  }
});

test('Desk exposes shared MTF layers and operational risk controls', () => {
  const ids = ['cMtfEnabled', 'cTravelMode', 'cMacroFilter', 'cMacro1', 'cMacro2', 'cConfirmTf', 'cTf', 'cSurfTf', 'cSurfTf2', 'cExitTf', 'cUseLearnedTf', 'cLevMode', 'cStopMode', 'cStopFixed', 'cStopAtr', 'cRiskPct'];
  for (const id of ids) assert.match(html, new RegExp('id="' + id + '"'), 'Missing shared control: ' + id);

  const saveFn = getBetween(html, 'async function saveCfg(extra){', 'async function sendCmd');
  assert.match(saveFn, /rawControl\.risk\.leverageMode/);
  assert.match(saveFn, /rawControl\.risk\.stopMode/);
  assert.match(saveFn, /rawControl\.risk\.riskPerTradePct/);
  assert.match(saveFn, /rawControl\.mtf\.macroPrimaryTf/);
  assert.match(saveFn, /rawControl\.mtf\.macroSecondaryTf/);
  assert.match(saveFn, /rawControl\.mtf\.confirmationTf/);
  assert.match(saveFn, /rawControl\.mtf\.useLearnedTimeframe/);
  assert.match(saveFn, /nextCfg\.engineControl=unified/);
  assert.match(html, /EncryptosEngineControl\.applyRemote\(confirmed\)/);
});

test('shared controls are consumed by Paper Bot, Auto-Loop, Super Panel and Cloud Worker', () => {
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const loop = fs.readFileSync(path.join(__dirname, '..', 'js/strategy/auto-scanner-loop.js'), 'utf8');
  const panel = fs.readFileSync(path.join(__dirname, '..', 'js/ui/super-ensemble-panel.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');

  assert.match(paper, /refreshOperationalConfig/);
  assert.match(paper, /engineControlSnapshot/);
  assert.match(paper, /stopModeApplied/);
  assert.match(loop, /EncryptosEngineControl\.resolveTimeframes/);
  assert.match(loop, /risk\.riskPerTradePct/);
  assert.match(panel, /controlApi\.resolveTimeframes\(tfOverride \|\| state\.tf/);
  assert.match(panel, /macroPrimary/);
  assert.match(panel, /riskCfg\.riskPerTradePct/);
  assert.match(worker, /EngineControlConfig\.resolveTimeframes/);
  assert.match(worker, /summarizeMacroTrend/);
  assert.match(worker, /macroVeto/);
});

test('Paper test mode exposes unlimited open positions consistently across Desk and Telegram worker', () => {
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const risk = fs.readFileSync(path.join(__dirname, '..', 'js/strategy/risk-guard.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');

  assert.match(html, /maxOpenPositions:0/);
  assert.match(html, /Limite de posições do Paper Bot/);
  assert.match(html, /maxOpenPositions:Math\.max\(0,Math\.round\(Number\(\$id\('cMaxO'\)\.value\)\|\|0\)\)/);
  assert.match(paper, /const PAPER_TEST_UNLIMITED_ENTRIES = true/);
  assert.match(paper, /maxOpen > 0 && sharedOpenCount >= maxOpen/);
  assert.match(paper, /maxTrades > 0 && tradesToday >= maxTrades/);
  assert.match(paper, /runtime\.openPositions\.some\(\(p\) => p\.symbol === sym\)/);
  assert.match(risk, /maxTradesPerDay > 0 && account\.tradesToday >= account\.maxTradesPerDay/);
  assert.match(worker, /const PAPER_TEST_UNLIMITED_ENTRIES = true/);
  assert.match(worker, /cfg\.maxOpenPositions > 0 && openList\.length >= cfg\.maxOpenPositions/);
  assert.match(worker, /cfg\.maxOpenLong > 0/);
  assert.match(worker, /cfg\.maxOpenShort > 0/);
});

test('configuration centre exposes all eight requested categories', () => {
  const categories = ['geral', 'risco', 'estrategias', 'bots', 'posicoes', 'firebase', 'telegram', 'visual'];
  for (const category of categories) {
    assert.match(html, new RegExp('data-cfg-tab="' + category + '"'));
    assert.match(html, new RegExp('data-cfg-pane="' + category + '"'));
  }
});

test('Desk configuration dialog opens before rendering and tab navigation remains wired', () => {
  const openFn = getBetween(html, 'var openM=function(){', "$id('btnCfg').onclick=openM");
  const closeFn = getBetween(html, 'var closeCfg=function(){', 'var openM=function(){');
  const tabFn = getBetween(html, 'function setCfgTab(key){', 'async function toggleBotFromRemoteState');

  assert.ok(openFn.indexOf("bg.classList.add('open')") < openFn.indexOf('renderCfg()'));
  assert.ok(openFn.includes("bg.setAttribute('aria-hidden','false')"));
  assert.ok(openFn.includes('catch(err)'));
  assert.ok(openFn.includes("fbVerifyLine"));
  assert.ok(closeFn.includes("setAttribute('aria-hidden','true')"));
  assert.ok(closeFn.includes("classList.remove('open')"));
  assert.ok(tabFn.includes("tab.classList.toggle('active',active)"));
  assert.ok(tabFn.includes("pane.classList.toggle('active',pane.getAttribute('data-cfg-pane')===key)"));
  assert.ok(html.includes("document.addEventListener('keydown'"));
});

test('independent Desk config controller opens, switches tabs, closes and provides save fallback', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/ui/desk-config-controller.js'), 'utf8');
  const listeners = {};
  const elements = new Map();

  function makeClassList() {
    const names = new Set();
    return {
      add(name) { names.add(name); },
      remove(name) { names.delete(name); },
      contains(name) { return names.has(name); },
      toggle(name, force) {
        const active = force === undefined ? !names.has(name) : Boolean(force);
        if (active) names.add(name); else names.delete(name);
        return active;
      }
    };
  }

  class FakeElement {
    constructor(id, attrs = {}) {
      this.id = id;
      this.attrs = { ...attrs };
      this.classList = makeClassList();
      this.style = {};
      this.disabled = false;
      this.value = '';
      this.onclick = null;
    }
    getAttribute(name) { return this.attrs[name] ?? null; }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    closest(selector) {
      const choices = selector.split(',').map(value => value.trim());
      if (choices.includes('#' + this.id)) return this;
      if (choices.includes('[data-cfg-tab]') && this.attrs['data-cfg-tab']) return this;
      return null;
    }
  }

  const ids = ['cfgBg', 'btnCfg', 'botAvatar', 'btnCloseCfg', 'btnSaveCfg', 'cFbSec', 'fbVerifyLine'];
  for (const id of ids) elements.set(id, new FakeElement(id));
  const tabs = ['geral', 'risco', 'estrategias', 'bots', 'posicoes', 'firebase', 'telegram', 'visual']
    .map(key => new FakeElement('tab-' + key, { 'data-cfg-tab': key }));
  const panes = ['geral', 'risco', 'estrategias', 'bots', 'posicoes', 'firebase', 'telegram', 'visual']
    .map(key => new FakeElement('pane-' + key, { 'data-cfg-pane': key }));

  const document = {
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) {
      if (selector === '[data-cfg-tab]') return tabs;
      if (selector === '[data-cfg-pane]') return panes;
      return [];
    },
    addEventListener(type, callback) {
      (listeners[type] ||= []).push(callback);
    },
    dispatch(type, event) {
      for (const callback of listeners[type] || []) callback(event);
    }
  };
  const windowListeners = {};
  const window = {
    console: { error() {} },
    addEventListener(type, callback) {
      (windowListeners[type] ||= []).push(callback);
    }
  };
  const context = { document, window, Promise, Array, String, Boolean, Object, setTimeout };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'desk-config-controller.js' });

  const click = target => document.dispatch('click', { target, preventDefault() {} });
  const bg = elements.get('cfgBg');

  click(elements.get('btnCfg'));
  assert.equal(bg.classList.contains('open'), true);
  assert.equal(bg.getAttribute('aria-hidden'), 'false');
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');

  click(tabs[1]);
  assert.equal(tabs[1].classList.contains('active'), true);
  assert.equal(panes[1].classList.contains('active'), true);
  assert.equal(panes[0].classList.contains('active'), false);

  click(elements.get('btnCloseCfg'));
  assert.equal(bg.classList.contains('open'), false);
  assert.equal(bg.getAttribute('aria-hidden'), 'true');

  click(elements.get('btnCfg'));
  document.dispatch('keydown', { key: 'Escape' });
  assert.equal(bg.classList.contains('open'), false);

  let saved = 0;
  window.EncryptosDeskConfigApi = {
    async save() { saved++; return true; }
  };
  click(elements.get('btnCfg'));
  click(elements.get('btnSaveCfg'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(saved, 1);
  assert.equal(bg.classList.contains('open'), false);
});

test('modeled equity and virtual tracking are not presented as broker balance or execution', () => {
  assert.match(html, /EQUITY MODELO/);
  assert.match(html, /não é saldo da corretora/);
  assert.match(html, /não envia ordens de fechamento à corretora/i);
  assert.match(html, /Remove somente o acompanhamento virtual/);
});

test('DEMO mode blocks remote commands and labels synthetic output', () => {
  const sendFn = getBetween(html, 'async function sendCmd(act,sym){', 'async function refreshBtcMasterFilter');
  assert.match(sendFn, /if\(S\.demo\)/);
  assert.match(sendFn, /A simulação não envia comandos para a nuvem/);
  assert.match(html, /DEMO · SINTÉTICO/);
});

test('saved Firebase secret is not echoed into the password field', () => {
  const renderFn = getBetween(html, 'function renderCfg(){', 'async function saveCfg(extra){');
  assert.match(renderFn, /cFbSec'\)\.value=''/);
  assert.match(html, /Deixe em branco para manter o valor atual/);
});

test('manual Bot toggles read the latest remote state and bootstrap a missing RTDB node', () => {
  const toggleFn = getBetween(html, 'async function toggleBotFromRemoteState(){', "$id('btnBotTgToggle').onclick");
  assert.match(toggleFn, /fbGetStatus\('telegram_cloud_config'\)/);
  assert.match(toggleFn, /remote\.data!==null/);
  assert.match(toggleFn, /var remoteConfig=remote\.data&&typeof remote\.data==='object'\?remote\.data:\{\}/);
  assert.match(toggleFn, /readBotOperationalState\(remoteConfig\)/);
  assert.match(toggleFn, /currentPaused/);
  assert.match(toggleFn, /if\(S\.demo\)/);
});

test('saving preferences initializes legacy operational state as paused without auto-starting the Bot', () => {
  const saveFn = getBetween(html, 'async function saveCfg(extra){', 'async function sendCmd');
  assert.match(saveFn, /currentOperationalKnown=currentOperational\.known&&!S\.botStateUnconfirmed/);
  assert.match(saveFn, /currentOperationalKnown\?currentOperational\.paused:true/);
  assert.match(saveFn, /Always maintain the shared operational envelope/);
  assert.match(saveFn, /applyBotOperationalState\(nextCfg,targetPaused/);
  assert.match(saveFn, /delete writeCfg\.paused/);
  assert.match(saveFn, /delete writeCfg\.enabled/);
  assert.match(saveFn, /delete writeCfg\.botActive/);
});

test('Desk uses the same nested operational state contract as Paper Bot and Cloud Worker', () => {
  const readFn = getBetween(html, 'function readBotOperationalState(c){', 'function applyBotOperationalState(c,paused,metadata){');
  const applyFn = getBetween(html, 'function applyBotOperationalState(c,paused,metadata){', 'function isBotPaused(c){');
  const toggleFn = getBetween(html, 'async function toggleBotFromRemoteState(){', "$id('btnBotTgToggle').onclick");
  const saveFn = getBetween(html, 'async function saveCfg(extra){', 'async function sendCmd');
  const syncFn = getBetween(html, 'async function syncCloud(firstBoot){', 'function savePrefs()');

  assert.match(readFn, /c\.operational&&typeof c\.operational==='object'\?c\.operational:c/);
  assert.match(readFn, /op\.paused/);
  assert.match(readFn, /op\.enabled/);
  assert.match(readFn, /op\.botActive/);
  assert.match(applyFn, /c\.operational=op/);
  assert.match(toggleFn, /readBotOperationalState\(remoteConfig\)/);
  assert.match(saveFn, /applyBotOperationalState\(nextCfg,targetPaused/);
  assert.match(saveFn, /readBotOperationalState\(confirmed\)/);
  assert.match(syncFn, /readBotOperationalState\(r\[1\]\)/);
  assert.match(syncFn, /S\.botStateUnconfirmed=!remoteOperational\.known/);
});

test('market and cloud indicators mark stale data explicitly', () => {
  assert.match(html, /MERCADO · DADOS ANTIGOS/);
  assert.match(html, /CLOUD · DADOS ANTIGOS/);
  assert.ok(html.includes('function refreshFreshness()'));
  assert.ok(html.includes('now-marketTs>30000'));
  assert.ok(html.includes('now-S.cloudLastSyncAt>45000'));
});


test('Desk shows independent status for System 1, collector, Cloud, Paper Bot and Auto-Loop', () => {
  for (const engine of ['system1', 'collector', 'telegramCloud', 'paperBot', 'autoLoop']) {
    assert.match(html, new RegExp('data-engine-card="' + engine + '"'));
  }
  assert.match(html, /collector_heartbeat/);
  assert.match(html, /EncryptosEngineRuntimeStatus\.read\(\)/);
  assert.match(html, /Sem avaliação recente do Sistema 1 no radar Cloud/);

  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const loop = fs.readFileSync(path.join(__dirname, '..', 'js/ui/auto-loop-view.js'), 'utf8');
  assert.match(index, /engine-runtime-status\.js/);
  assert.match(html, /engine-runtime-status\.js/);
  assert.match(paper, /publish\('paperBot'/);
  assert.match(loop, /publish\('autoLoop'/);
  assert.match(loop, /getStateSummary/);
});

test('shared runtime status helper safely publishes and reads per-engine heartbeats', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/core/engine-runtime-status.js'), 'utf8');
  const store = new Map();
  const context = {
    localStorage: {
      getItem: (key) => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value))
    },
    Date,
    JSON,
    Object,
    String,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
    dispatchEvent: () => true
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'engine-runtime-status.js' });
  const api = context.EncryptosEngineRuntimeStatus;
  assert.ok(api);
  assert.equal(api.publish('paperBot', { enabled: true, openPositions: 2 }), true);
  assert.equal(api.publish('autoLoop', { enabled: false, cycleCount: 4 }), true);
  assert.equal(api.read('paperBot').enabled, true);
  assert.equal(api.read('paperBot').openPositions, 2);
  assert.equal(api.read('autoLoop').cycleCount, 4);
  assert.ok(api.read('paperBot').updatedAt > 0);
  assert.equal(api.publish('invalid engine!', {}), false);
});


test('Desk displays the published per-coin System 1 × Telegram Cloud comparison', () => {
  for (const id of ['systemComparisonPanel', 'systemComparisonFreshness', 'systemComparisonRows', 'cmpEvaluated', 'cmpS1Triggered', 'cmpCloudVeto', 'cmpAligned', 'cmpCloudOnly']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /SISTEMA 1 · DECISÃO/);
  assert.match(html, /TELEGRAM CLOUD · DECISÃO/);
  assert.match(html, /MOTIVO \/ AUDITORIA/);
  assert.match(html, /system1Comparisons/);
  assert.match(html, /cloudScore/);
  assert.match(html, /cloudSide/);
  assert.match(html, /comparisonDivergenceLabel/);
  assert.match(html, /esc\(reason\)/);
  assert.match(html, /não é um veto explícito/);
  assert.match(html, /renderSystemComparison\(\)/);
});


test('Desk tracks config revision delivery and each actual Firebase consumer separately', () => {
  assert.match(html, /id="configSyncPanel"/);
  for (const engine of ['desk', 'system1', 'telegramCloud', 'paperBot', 'autoLoop', 'collector']) {
    assert.match(html, new RegExp('data-config-sync="' + engine + '"'));
  }
  assert.match(html, /configRevision='desk-'\+configRevisionAt/);
  assert.match(html, /confirmed\.configRevision\|\|''\)===configRevision/);
  assert.match(html, /engine_config_sync_status/);
  assert.match(html, /sourceRevision/);
  assert.match(html, /configSnapshotLabel/);
  assert.match(html, /currentDeskConfigSnapshot/);
  assert.match(html, /configSnapshot/);
  assert.match(html, /CONFIG LEGADA/);
  assert.match(html, /Usa LocalStorage próprio/);
  assert.match(html, /não lê telegram_cloud_config/);
  assert.match(html, /renderConfigSyncStatus\(\)/);

  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const engine = fs.readFileSync(path.join(__dirname, '..', 'js/core/engine-control-config.js'), 'utf8');
  const auto = fs.readFileSync(path.join(__dirname, '..', 'js/strategy/auto-scanner-loop.js'), 'utf8');
  const autoView = fs.readFileSync(path.join(__dirname, '..', 'js/ui/auto-loop-view.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  assert.match(paper, /publishSyncAck\('paperBot'/);
  assert.match(engine, /engine_config_sync_status\/\s*'\s*\+\s*name/);
  assert.match(auto, /configUpdatedAt = Date\.now\(\)/);
  assert.match(autoView, /configSource: 'localStorage'/);
  assert.match(worker, /publishConfigSyncReceipt\(\s*'telegramCloud'/);
  assert.match(worker, /publishConfigSyncReceipt\(\s*'system1'/);
});

test('inline JavaScript parses without syntax errors', () => {
  let index = 0;
  let checked = 0;
  while ((index = html.indexOf('<script', index)) !== -1) {
    const openingEnd = html.indexOf('>', index);
    const closing = html.indexOf('</script>', openingEnd);
    assert.notEqual(openingEnd, -1);
    assert.notEqual(closing, -1);
    const openingTag = html.slice(index, openingEnd + 1);
    const body = html.slice(openingEnd + 1, closing);
    if (!/\bsrc\s*=/.test(openingTag) && body.trim()) {
      new vm.Script(body, { filename: 'desk.html:inline-script' });
      checked++;
    }
    index = closing + '</script>'.length;
  }
  assert.ok(checked > 0, 'No inline JavaScript was syntax-checked');
});

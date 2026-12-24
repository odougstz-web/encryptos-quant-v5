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
  const saveFn = getBetween(html, 'async function saveCfg(){', 'async function sendCmd');
  const saveHandler = getBetween(html, "$id('btnSaveCfg').onclick", "$id('btnCloseAll').onclick");

  assert.match(saveFn, /delete writeCfg\.operational/);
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

  const saveFn = getBetween(html, 'async function saveCfg(){', 'async function sendCmd');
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

test('shared controls are consumed by Paper Bot, Super Panel and Cloud Worker', () => {
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const panel = fs.readFileSync(path.join(__dirname, '..', 'js/ui/super-ensemble-panel.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');

  assert.match(paper, /refreshOperationalConfig/);
  assert.match(paper, /engineControlSnapshot/);
  assert.match(paper, /stopModeApplied/);
  assert.match(panel, /controlApi\?\.resolvePaperEntryTimeframes\?\.\(/);
  assert.match(panel, /macroPrimary/);
  assert.match(panel, /riskCfg\.riskPerTradePct/);
  assert.match(worker, /EngineControlConfig\.resolvePaperEntryTimeframes/);
  assert.match(worker, /summarizeMacroTrend/);
  assert.match(worker, /macroVeto/);
});

test('Paper unlimited mode is explicit and finite Desk / Paper / Cloud caps remain active by default', () => {
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');
  const risk = fs.readFileSync(path.join(__dirname, '..', 'js/strategy/risk-guard.js'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');

  assert.match(html, /maxOpenPositions:6/);
  assert.match(html, /id="cUnlimitedPaperEntries"/);
  assert.match(html, /allowUnlimitedPaperEntries:\$id\('cUnlimitedPaperEntries'\)\.checked/);
  assert.match(html, /maxOpenPositions:\$id\('cUnlimitedPaperEntries'\)\.checked\?0:Math\.max\(1/);
  assert.doesNotMatch(html, /var c=S\.cfg; c\.maxOpenPositions=0/);
  assert.match(paper, /cfg\.allowUnlimitedPaperEntries === true \? 0/);
  assert.match(paper, /maxOpen > 0 && sharedOpenCount >= maxOpen/);
  assert.match(paper, /maxTrades > 0 && tradesToday >= maxTrades/);
  assert.match(paper, /runtime\.openPositions\.some\(\(p\) => p\.symbol === sym\)/);
  assert.match(risk, /maxTradesPerDay > 0 && account\.tradesToday >= account\.maxTradesPerDay/);
  assert.match(worker, /allowUnlimitedPaperEntries/);
  assert.match(worker, /maxOpenPositions: cfg\.allowUnlimitedPaperEntries \? 0 : cfg\.maxOpenPositions/);
  assert.match(worker, /maxOpenLong: cfg\.allowUnlimitedPaperEntries \? 0 : cfg\.maxOpenLong/);
  assert.match(worker, /maxOpenShort: cfg\.allowUnlimitedPaperEntries \? 0 : cfg\.maxOpenShort/);
  assert.match(worker, /maxTradesPerDay:/);
  assert.match(worker, /UnifiedPaperEngine\.reserveOpen\(getPaperLedger\(\),/);
  assert.match(worker, /paperMigrationsReady/);
  assert.doesNotMatch(worker, /fbReq\('paperbot_local_open_state', 'GET'\)/);
  assert.doesNotMatch(worker, /estado_paper_local_nao_sincronizado/);
  assert.doesNotMatch(paper, /PAPER_TEST_UNLIMITED_ENTRIES/);
  assert.doesNotMatch(worker, /PAPER_TEST_UNLIMITED_ENTRIES/);
});

test('configuration centre exposes all eight requested categories', () => {
  const categories = ['geral', 'risco', 'estrategias', 'bots', 'posicoes', 'firebase', 'telegram', 'visual'];
  for (const category of categories) {
    assert.match(html, new RegExp('data-cfg-tab="' + category + '"'));
    assert.match(html, new RegExp('data-cfg-pane="' + category + '"'));
  }
});

test('modeled equity and virtual tracking are not presented as broker balance or execution', () => {
  assert.match(html, /SALDO PAPER/);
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
  const renderFn = getBetween(html, 'function renderCfg(){', 'async function saveCfg(){');
  assert.match(renderFn, /cFbSec'\)\.value=''/);
  assert.match(html, /Deixe em branco para manter o valor atual/);
});

test('manual Bot toggles read the latest remote state before changing it', () => {
  const toggleFn = getBetween(html, 'async function toggleBotFromRemoteState(){', "$id('btnBotTgToggle').onclick");
  assert.match(toggleFn, /fbGetStatus\('telegram_cloud_config'\)/);
  assert.match(toggleFn, /cloudClient\.setPaused\(nextPaused\)/);
  assert.doesNotMatch(toggleFn, /saveCfg\(/);
  assert.match(toggleFn, /if\(S\.demo\)/);
});

test('market and cloud indicators mark stale data explicitly', () => {
  assert.match(html, /MERCADO · DADOS ANTIGOS/);
  assert.match(html, /CLOUD · DADOS ANTIGOS/);
  assert.ok(html.includes('function refreshFreshness()'));
  assert.ok(html.includes('now-marketTs>30000'));
  assert.ok(html.includes('now-S.cloudLastSyncAt>45000'));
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


test('Desk exposes and saves Cloud Worker settings through the shared Firebase contract', () => {
  const ids = ['cEngineCandles','cEngineCandidates','cMinStop','cMinCorridor','cBeAtr','cMaxHold','cRiskBudget','cCapitalUsd','cEnableReversals','cUseLiquidity','cEnableMl','cOnlyAlpha','cAutoTighten'];
  for (const id of ids) assert.match(html, new RegExp('id="' + id + '"'), 'Missing Cloud Worker control: ' + id);
  const saveFn = getBetween(html, 'async function saveCfg(){', 'async function sendCmd');
  assert.match(saveFn, /rawControl\.worker\.engineCandlesLimit/);
  assert.match(saveFn, /rawControl\.worker\.engineMaxCandidates/);
  assert.match(saveFn, /rawControl\.worker\.enableReversals/);
  assert.match(saveFn, /rawControl\.worker\.useLiquidityFilter/);
  assert.match(saveFn, /rawControl\.worker\.onlyBinanceAlpha/);
  assert.match(saveFn, /fbPatchChecked\('telegram_cloud_config',writeCfg\)/);
});

test('the main terminal no longer loads the independent Auto Scanner Loop', () => {
  assert.doesNotMatch(html, /auto-scanner-loop\.js/);
  assert.doesNotMatch(html, /RADAR AUTOMÁTICO EM LOOP/);
});


test('Desk publishes a revision marker and displays per-consumer receipts without changing strategy gates', () => {
  assert.match(html, /id="configSyncPanel"/);
  for (const consumer of ['desk','telegramCloud','paperBot','autoLoop','collector']) {
    assert.match(html, new RegExp('data-config-sync="' + consumer + '"'));
  }
  const saveFn = getBetween(html, 'async function saveCfg(){', 'async function sendCmd');
  assert.match(saveFn, /configRevisionAt/);
  assert.match(saveFn, /configRevisionSource='desk'/);
  assert.match(saveFn, /confirmed\.configRevision/);
  assert.match(html, /engine_config_sync_status/);
  assert.match(html, /function renderConfigSyncStatus\(\)/);
  assert.match(html, /não consome telegram_cloud_config/);
});


test('Desk exposes and persists shared directional caps', () => {
  assert.match(html, /id="cMaxLong"/);
  assert.match(html, /id="cMaxShort"/);
  assert.match(html, /maxOpenLong:\$id\('cUnlimitedPaperEntries'\)\.checked\?0:Math\.max/);
  assert.match(html, /maxOpenShort:\$id\('cUnlimitedPaperEntries'\)\.checked\?0:Math\.max/);
  assert.match(html, /rawControl\.risk\.maxOpenLong=/);
  assert.match(html, /rawControl\.risk\.maxOpenShort=/);
});

test('Desk positions separate canonical Cloud, local and recent closes without inventing metrics', () => {
  const panel = require('../js/ui/desk-positions.js');
  const t = 1797770000000;
  const cloud = { symbol:'OUSDT', side:'LONG', source:'PAPER_CLOUD', status:'OPEN', entry:.9292 };
  const local = { symbol:'TRUTHUSDT', side:'LONG', source:'PAPER_RADAR', status:'OPEN', entry:.005481 };
  const base = { open:[cloud,local] };
  const events = panel.groupEvents({
    50:{ type:'OPENED', at:t-300, positionId:'PAPER_OLD', ...cloud },
    51:{ type:'CLOSED', at:t-200, positionId:'PAPER_OLD', ...cloud,
      closeRecord:{history:{side:'LONG',entry:1,exit:1.02,maxWavePct:7,roePct:19}} },
    52:{ type:'OPENED', at:t-100, positionId:'PAPER_CURRENT', ...cloud }
  });
  assert.deepEqual(panel.openIds(base,events.opened),['PAPER_CURRENT']);
  const details = { updatedAt:t-1, open:[{...cloud,snapshot:{lastRoePct:124.7,mfePct:17.8,surfStage:3,lastTickSec:t/1000-10}}], closed:events.closed };
  const shown = panel.model(base,details,t);
  assert.equal(shown.cloud[0].roe,124.7);
  assert.equal(shown.cloud[0].stage,3);
  assert.equal(shown.local[0].roe,null);
  assert.equal(shown.local[0].stage,null);
  assert.equal(shown.closed[0].mfe,7);
  const current = { id:'PAPER_CURRENT', symbol:cloud.symbol, side:cloud.side, entry:cloud.entry, ts:t-100,
    roePct:-8.2, mfePct:4.3 };
  const initial = { updatedAt:t-1, open:[{...cloud,snapshot:{lastRoePct:0,mfePct:0}}]};
  assert.equal(panel.model(base,initial,t).cloud[0].roe,null);
  assert.equal(panel.model(base,initial,t,[current]).cloud[0].roe,-8.2);
  assert.equal(panel.model(base,initial,t,[{...current,entry:1}]).cloud[0].roe,null);
  assert.equal(panel.model(base,initial,t,[{...current,ts:t-120001}]).cloud[0].roe,null);
  assert.match(panel.rowHtml(panel.model(base,initial,t,[current]).cloud[0],{price:()=>'$0.92920'}),/data-tone="loss">-8.2% ROE/);
  assert.equal(panel.model(base,details,t+120000).cloud[0].roe,null);
  assert.equal(panel.model(null,details,t).cloud,null);
  assert.equal(panel.model({open:[]},details,t).cloud.length,0);
  assert.equal(panel.model(base,{...details,open:[{...details.open[0],entry:1}]},t).cloud[0].roe,null);
  const view = panel.rowHtml({...shown.cloud[0],statusLabel:'<img src=x>'},{price:()=>'$0.92920',close:true});
  assert.match(view,/\+124\.7% ROE/);
  assert.match(view,/Escada 3\/4/);
  assert.equal((view.match(/class="is-lit"/g)||[]).length,4);
  assert.doesNotMatch(view,/<img/);
  assert.match(view,/data-dp-close="OUSDT"/);
  assert.doesNotMatch(panel.rowHtml(shown.local[0],{price:()=>'$0.005481',close:true}),/data-dp-close/);
});

test('Desk estimates live ROE only from fresh exact USD-M marks and ledger-confirmed quantities', () => {
  const live = require('../js/ui/desk-live-marks.js');
  const execution = require('../js/strategy/paper-execution.js');
  const now=1797738000000;
  const row={symbol:'OUSDT',side:'LONG',source:'PAPER_CLOUD',status:'OPEN',entry:100,remainingFraction:.5};
  const record={...row,marginUsd:100,remainingQty:5,realizedNetUsd:15,openedAt:now-20000,snapshot:{
    legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol:'OUSDT',side:'LONG',source:'DIRECT_USD_M_WEBSOCKET'}
  }};
  const b=live.basis(row,record);
  assert.ok(b);
  assert.equal(live.basis(row,{...record,status:'CLOSING'}),null);
  assert.equal(live.basis(row,{...record,remainingFraction:1}),null);
  assert.equal(live.basis(row,{...record,snapshot:{}}),null);
  assert.equal(live.basis(row,{...record,snapshot:{legacyPaperReceipt:{...record.snapshot.legacyPaperReceipt,source:'BITGET'}}}),null);
  const packet={stream:'ousdt@markPrice@1s',data:{e:'markPriceUpdate',s:'OUSDT',p:'98',E:now-100}};
  const q=live.quoteEvent(packet,now);
  assert.equal(live.estimate(b,q,now).roe,15+execution.leg('LONG',100,98,5).netUsd);
  assert.equal(live.estimate(b,{...q,price:90},now).roe,15+execution.leg('LONG',100,90,5).netUsd);
  assert.equal(live.estimate(b,{...q,ts:now-10000},now),null);
  assert.equal(live.estimate({...b,openedAt:now-10},q,now),null);
  assert.equal(live.quoteEvent({...packet,stream:'ethusdt@markPrice@1s'},now),null);
  assert.equal(live.quoteEvent({...packet,data:{...packet.data,E:now+3000}},now),null);
  assert.equal(live.quoteEvent({...packet,data:{...packet.data,p:'0'}},now),null);
});

test('Desk saves and displays the Paper structural risk contract and waits for an effective worker receipt',()=>{
 assert.match(html,/id="cStp"[^>]*max="3\.5"/);
 assert.match(html,/id="cStopMode"[^>]*disabled/);
 assert.match(html,/id="cLev"[^>]*max="25"/);
 assert.match(html,/normalizePaperRisk\(rawControl\)/);
 assert.match(html,/paperRiskPolicy:'STRUCTURAL_MARGIN_V2'/);
 assert.match(html,/RISCO A CONFIRMAR/);
 const mainRisk=html.slice(html.indexOf('Paper · stop estrutural e exposição'),html.indexOf('Parâmetros avançados · pontuação'));
 assert.match(mainRisk,/id="cPaperMarginPct"/);
 assert.match(mainRisk,/id="cPaperLossRoePct"/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Paper Bot enforces shared position and stop-risk limits', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /sharedOpenCount >= maxOpen/);
  assert.match(source, /sharedSideCount >= maxOpenSide/);
  assert.match(source, /cfg\.maxOpenLong/);
  assert.match(source, /cfg\.maxOpenShort/);
  assert.match(source, /Stop estrutural excede limite global/);
  assert.match(source, /riskPct = Math\.max\(0\.05, Math\.min\(3,/);
  assert.match(source, /EncryptosPaperExecution\.size/);
  assert.match(source, /EncryptosUnifiedPaperEngine\.transition\(pos,/);
  assert.match(read('js/strategy/unified-paper-engine.js'), /PaperExecution\.step\(/);
});

test('recent Chart bridge orders are checked at startup, risk-vetoed and retried at bounded cadence', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /ageMs > 120000/);
  assert.match(source, /openPaperPosition\(ord, \{ manual: false, source: 'Ponte Ativa Chart\/Backtest' \}\)/);
  assert.match(source, /lastPendingAttemptAt/);
  assert.match(source, /< 30000\) return/);
  assert.doesNotMatch(source, /const initOrd = safeRead\(PENDING_ORDER_KEY/);
});

test('Super Panel awaits the Paper Bot, avoids duplicate attempts and reports the ledger veto', async () => {
  const source = read('js/ui/super-ensemble-panel.js');
  const payloads = [];
  const messages = [];
  let settleOpen;
  const context = {
    root: { EncryptosPaperTelegram: {
      openPaperPosition: payload => {
        payloads.push(payload);
        return new Promise(resolve => { settleOpen = resolve; });
      }
    } },
    state: { pendingManual: new Set() },
    toast: message => messages.push(message),
    lsSet: () => assert.fail('A recusa do Paper Bot não deve enfileirar outra ordem')
  };
  vm.createContext(context);
  vm.runInContext(source.slice(
    source.indexOf('  async function dispatchToPaperBot('),
    source.indexOf('  function toggleCoinInC3(')
  ), context);
  const signal = { symbol: 'POWERUSDT', tf: '5m', readyToEnter: true, plan: {},
    chosenEngine: { id: 'E3', shortName: 'E3' } };
  const pending = context.dispatchToPaperBot(signal, true);
  await context.dispatchToPaperBot(signal, true);
  assert.equal(payloads.length, 1);
  assert.deepEqual(messages, []);

  settleOpen({ ok: false, reason: 'Ledger Paper não confirmou a reserva.' });
  await pending;
  assert.match(messages[0], /Ledger Paper não confirmou a reserva/);
  assert.equal(context.state.pendingManual.size, 0);
  assert.doesNotMatch(source, /maybeAutoExecutePaper|autoPaperExec/);
  assert.equal(payloads.length, 1);
});

test('Fractal Surf tracks the third target separately from the BE / LIQ1 / LIQ2 ladder stages', () => {
  const source = read('js/strategy/surf-exit.js');
  assert.match(source, /hitLiq3 = false/);
  assert.match(source, /if \(!surfLadderMode && !hitLiq3 && reached\(favP, target\)\)/);
  assert.match(source, /hitLiq3 = true/);
  assert.match(source, /hitLiq3 \? 2\.65 : 3\.05/);
  assert.match(source, /surfStage: surfLadderMode \? \(hitLiq2 \? 3 : \(hitLiq1 \? 2 : \(hitBe \? 1 : 0\)\)\)/);
  assert.match(source, /partialStage: surfLadderMode \? \(hitLiq2 \? 2 : \(hitLiq1 \? 1 : 0\)\)/);
  assert.doesNotMatch(source, /enteredMegaSurf/);
});


test('Super Panel uses the shared Cloud adaptive risk planner without replacing its E1/E2/E3 entry decision', () => {
  const panel = read('js/ui/super-ensemble-panel.js');
  assert.match(panel, /root\.EncryptosAdaptiveRisk/);
  assert.match(panel, /computePersonalizedTradePlan\(/);
  assert.match(panel, /adaptivePlanRequired/);
  assert.match(panel, /adaptivePlanValid/);
  assert.match(panel, /adaptiveRiskPlan: auditedItem\.adaptiveRiskPlan/);
  assert.match(panel, /setupBucket: candidate\.bucket/);
  assert.match(panel, /btcRegime: state\.btcRegime/);
  assert.match(panel, /btcEas: candidate\.btcEas/);
  assert.match(panel, /readyToEnter = engineDecision\.readyToEnter && !candleShieldVeto && \(!adaptivePlanRequired \|\| adaptivePlanValid\) && flowGate\.approved/);
});

test('Paper applies validated Cloud stop/leverage but sizes and exits with the local Paper account', () => {
  const paper = read('js/core/paperbot-telegram-live.js');
  assert.match(paper, /adaptivePlanRequired = Boolean\(candidateAdaptivePlan && cfg\.leverageMode !== 'FIXED'\)/);
  assert.match(paper, /candidateAdaptivePlan\.feasible === true/);
  assert.match(paper, /candidateAdaptivePlan\.leverage/);
  assert.match(paper, /adaptivePlanAppliedToStructure = Boolean\(adaptivePlanValid && stopMode === 'STRUCTURAL'\)/);
  assert.match(paper, /let stop = adaptivePlanAppliedToStructure \? Number\(candidateAdaptivePlan\.stop\)/);
  assert.match(paper, /adaptiveRiskPlan: adaptivePlanValid \? JSON\.parse\(JSON\.stringify\(candidateAdaptivePlan\)\) : null/);
  assert.match(paper, /const sz = computeSizing\(entry, stop, lev\)/);
  assert.match(paper, /Paper keeps its existing exit ladder/);
  assert.doesNotMatch(paper, /candidateAdaptivePlan\.sizing\.qty/);
});

test('Fixed leverage remains an override while ATR/FIXED_PCT preserve Desk stop settings', () => {
  const paper = read('js/core/paperbot-telegram-live.js');
  const panel = read('js/ui/super-ensemble-panel.js');
  assert.match(paper, /cfg\.leverageMode === 'FIXED'/);
  assert.match(paper, /stopMode === 'FIXED_PCT'/);
  assert.match(paper, /stopMode === 'ATR'/);
  assert.match(panel, /stopMode === 'STRUCTURAL'/);
  assert.match(panel, /leverageMode \|\| 'ADAPTIVE'/);
});


test('Adaptive leverage plan is used with Paper structural, ATR and fixed-percent stop modes', () => {
  const panel = read('js/ui/super-ensemble-panel.js');
  const paper = read('js/core/paperbot-telegram-live.js');
  assert.match(panel, /adaptivePlanRequired = String\(riskCfg\.leverageMode \|\| 'ADAPTIVE'\)\.toUpperCase\(\) !== 'FIXED'/);
  assert.match(panel, /if \(stopMode === 'STRUCTURAL'\)/);
  assert.match(panel, /keep explicit ATR\/FIXED_PCT stops, but share adaptive leverage/);
  assert.match(paper, /adaptivePlanRequired = Boolean\(candidateAdaptivePlan && cfg\.leverageMode !== 'FIXED'\)/);
  assert.match(paper, /const adaptivePlanAppliedToStructure = Boolean\(adaptivePlanValid && stopMode === 'STRUCTURAL'\)/);
  assert.match(paper, /const requestedLev = adaptivePlanValid/);
  assert.match(paper, /let stop = adaptivePlanAppliedToStructure/);
  assert.match(paper, /adaptiveRiskPlanAppliedToStructure: adaptivePlanAppliedToStructure/);
  assert.match(paper, /Paper keeps its existing exit ladder/);
  assert.match(paper, /const liq1 = !stopWasOverridden && Number\(rawOrder\?\.liq1\) > 0/);
  assert.match(paper, /const liq2 = !stopWasOverridden && Number\(rawOrder\?\.liq2\) > 0/);
  assert.match(paper, /const sz = computeSizing\(entry, stop, lev\)/);
});

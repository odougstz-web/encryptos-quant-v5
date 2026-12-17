'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const playbook = require('../js/strategy/strategy-playbook.js');

test('E1 só fica pronta com caixa inicial, origem, rompimento e fluxo alinhado', () => {
  const base = {
    bucket: 'E1_WAVE_START',
    initialBaseFormed: true,
    nearOrigin: true,
    firstImpulseBreakout: true,
    flowConfirmed: true,
    trendConfirmed: true
  };
  assert.equal(playbook.evaluate(base).ready, true);
  assert.match(playbook.evaluate({ ...base, nearOrigin: false }).reason, /afastado da origem/);
  assert.equal(playbook.evaluate({ ...base, extended: true }).ready, false);
  assert.equal(playbook.evaluate({ ...base, firstImpulseBreakout: false }).ready, false);
});

test('E2 aguarda o primeiro impulso, pullback real, estrutura e retomada', () => {
  const base = {
    bucket: 'E2_PULLBACK',
    firstImpulseDone: true,
    pullbackTouchedZone: true,
    pullbackHeldStructure: true,
    pullbackReclaimed: true,
    flowConfirmed: true,
    trendConfirmed: true
  };
  assert.equal(playbook.evaluate(base).ready, true);
  assert.match(playbook.evaluate({ ...base, pullbackTouchedZone: false }).reason, /aguardando pullback/);
  assert.match(playbook.evaluate({ ...base, pullbackHeldStructure: false }).reason, /não preservou/);
  assert.match(playbook.evaluate({ ...base, pullbackReclaimed: false }).reason, /aguardando retomada/);
});

test('E3 só confirma segunda perna depois de nova acumulação, caixa e rompimento', () => {
  const base = {
    bucket: 'E3_NEW_OPPORTUNITY',
    firstImpulseDone: true,
    secondBaseFormed: true,
    secondBoxFormed: true,
    secondLegBreakout: true,
    flowConfirmed: true,
    trendConfirmed: true
  };
  assert.equal(playbook.evaluate(base).ready, true);
  assert.match(playbook.evaluate({ ...base, secondBaseFormed: false }).reason, /aguardando reacumulação/);
  assert.match(playbook.evaluate({ ...base, secondBoxFormed: false }).reason, /caixa válida/);
  assert.match(playbook.evaluate({ ...base, secondLegBreakout: false }).reason, /novo arranque/);
});

test('uma estratégia não toma emprestado o gatilho da outra', () => {
  const result = playbook.evaluate({
    bucket: 'E2_PULLBACK',
    initialBaseFormed: true,
    nearOrigin: true,
    firstImpulseBreakout: true,
    flowConfirmed: true,
    trendConfirmed: true
  });
  assert.equal(result.selectedKey, 'E2');
  assert.equal(result.ready, false);
  assert.equal(result.byStrategy.E1.ready, false);
  assert.equal(result.byStrategy.E3.ready, false);
});

test('proteção, exaustão, falta de fluxo ou tendência mantêm a estratégia em espera', () => {
  const base = {
    bucket: 'E3_NEW_OPPORTUNITY',
    firstImpulseDone: true,
    secondBaseFormed: true,
    secondBoxFormed: true,
    secondLegBreakout: true,
    flowConfirmed: true,
    trendConfirmed: true
  };
  for (const patch of [{ shieldVeto: true }, { exhaustionDetected: true }, { flowConfirmed: false }, { trendConfirmed: false }]) {
    assert.equal(playbook.evaluate({ ...base, ...patch }).ready, false);
  }
});

test('Super Painel usa o playbook canônico e registra evidência A1-A12', () => {
  const fs = require('node:fs');
  const panel = fs.readFileSync(path.join(__dirname, '../js/ui/super-ensemble-panel.js'), 'utf8');
  const bootstrap = fs.readFileSync(path.join(__dirname, '../js/ui/index-bootstrap.js'), 'utf8');
  assert.match(panel, /EncryptosStrategyPlaybook/);
  assert.match(panel, /agentApi\.evaluateCandle12Agents/);
  assert.match(panel, /playbook:\s*playbook,\s*agentAudit:\s*agentAudit/);
  assert.match(panel, /winner = candidatesE\.find/);
  assert.match(panel, /eq-se-evidence/);
  assert.match(bootstrap, /strategy-playbook\.js\?v=1\.0\.0/);
  assert.match(bootstrap, /super-ensemble-panel\.js\?v=1\.5\.0/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const contract = require('../js/ml/mega-brain-contract.js');
const trainer = require('../cloud-worker/ml-trainer.js');
const bridge = require('../js/ml/ml-brain-bridge.js');

function makeVotes(overrides = {}) {
  return contract.AGENT_IDS.map((id) => ({
    id,
    vote: overrides[id]?.vote || 'OK',
    available: overrides[id]?.available !== false,
    detail: overrides[id]?.detail || ''
  }));
}

function makeAgentRows(perStrategy = 48) {
  const rows = [];
  for (const strategyKey of ['E1', 'E2', 'E3']) {
    for (let i = 0; i < perStrategy; i++) {
      const y = i % 2 === 0 ? 1 : 0;
      const voteScore = y ? 1 : -1;
      const agentVector = [];
      for (let a = 0; a < 12; a++) agentVector.push(voteScore, 1);
      rows.push({
        id: strategyKey + '_' + i,
        symbol: 'SOLUSDT',
        tf: '1m',
        candle_time: 1700000000 + rows.length * 3600,
        strategyKey,
        y_win: y,
        y_mega: y && i % 4 === 0 ? 1 : 0,
        vec16: new Array(16).fill(voteScore),
        agentVector,
        sampleWeight: 1
      });
    }
  }
  return rows;
}

test('Mega Brain: estratégia desconhecida nunca é inferida a partir do vec16', () => {
  const vec16 = new Array(16).fill(0.8);
  assert.equal(contract.normalizeStrategyKey('E2_PULLBACK'), 'E2');
  assert.equal(contract.normalizeStrategyKey('E3-SWEEP'), 'E3');
  assert.equal(contract.normalizeStrategyKey({ strategyBucket: 'E1_WAVE_START' }), 'E1');
  assert.equal(contract.normalizeStrategyKey('UNCLASSIFIED'), null);
  assert.equal(trainer.classifyStrategyBucketFromSample({ vec16 }), null);
  assert.equal(trainer.classifyStrategyBucketFromSample({ bucket: 'E2_PULLBACK', vec16 }), 'E2');
});

test('Mega Brain: preserva os 12 votos e diferencia evidência ausente de WARN real', () => {
  const votes = makeVotes({ A7: { vote: 'WARN', available: false } });
  const normalized = contract.normalizeAgentVotes(votes);
  assert.equal(normalized.length, 12);
  assert.equal(normalized[6].id, 'A7');
  assert.equal(normalized[6].available, false);

  const vector = contract.encodeAgentVotes(votes);
  assert.equal(vector.length, 24);
  assert.deepEqual(vector.slice(12, 14), [0, 0]);

  const onlyEleven = votes.slice(1);
  assert.equal(contract.normalizeAgentVotes(onlyEleven), null);
  assert.equal(contract.encodeAgentVotes(onlyEleven), null);
});

test('Mega Brain: só gera observação para trade fechado e contexto completo', () => {
  const base = {
    id: 'PB_SOLUSDT_1700000000',
    symbol: 'SOLUSDT',
    tf: '15m',
    side: 'LONG',
    timeSec: 1700000000,
    entryPrice: 100,
    outcome: 'WIN',
    mfePct: 12.5,
    maePct: 1.4,
    netPct: 3.2,
    strategyKey: 'E1_WAVE_START',
    vec16: new Array(16).fill(0.25),
    agents: makeVotes({ A8: { vote: 'WARN', available: false } })
  };
  const observation = contract.createObservation(base, 1700000001234);
  assert.equal(observation.schema, 'encryptos.ml.agent-observation.v1');
  assert.equal(observation.strategyKey, 'E1');
  assert.equal(observation.y_win, 1);
  assert.equal(observation.y_mega, 0);
  assert.equal(observation.agentVector.length, 24);
  assert.equal(observation.agentVector[14], 0);
  assert.equal(observation.agentVector[15], 0);
  assert.equal(observation.capturedAt, 1700000001234);

  assert.equal(contract.createObservation({ ...base, outcome: 'OPEN' }), null);
  assert.equal(contract.createObservation({ ...base, agents: makeVotes().slice(0, 11) }), null);
  assert.equal(contract.createObservation({ ...base, vec16: [1, 2] }), null);
});

test('Mega Brain: treina cabeça global 24D e especialistas isolados por E1/E2/E3', () => {
  const rows = makeAgentRows();
  const models = trainer.trainAgentVoteModels(rows);
  assert.equal(models.global.isActive, true);
  assert.equal(models.global.weights.length, 24);
  assert.equal(models.global.featureCount, 24);
  assert.equal(models.sampleCount, rows.length);
  for (const strategyKey of ['E1', 'E2', 'E3']) {
    assert.equal(models.byStrategy[strategyKey].isDedicated, true);
    assert.equal(models.byStrategy[strategyKey].winModel.weights.length, 24);
    assert.equal(models.strategyCounts[strategyKey], 48);
  }
});

test('Mega Brain: especialista não empresta perdas de outra estratégia', () => {
  const samples = [];
  for (let i = 0; i < 16; i++) {
    samples.push({
      id: 'E1_WIN_' + i,
      strategyKey: 'E1',
      y_win: 1,
      y_mega: 0,
      candle_time: 1700000000 + i * 3600,
      vec16: new Array(16).fill(0.5),
      sampleWeight: 1
    });
  }
  for (let i = 0; i < 40; i++) {
    samples.push({
      id: 'E2_LOSS_' + i,
      strategyKey: 'E2',
      y_win: 0,
      y_mega: 0,
      candle_time: 1800000000 + i * 3600,
      vec16: new Array(16).fill(-0.5),
      sampleWeight: 1
    });
  }
  const fallback = { weights: new Array(16).fill(0), bias: 0 };
  const models = trainer.trainStrategySpecialists(samples, fallback);
  assert.equal(models.E1.isDedicated, false);
  assert.equal(models.E1.winModel, fallback);
});

test('Mega Brain: runtime seleciona especialista explícito e incorpora A1-A12 quando treinado', () => {
  const zero16 = new Array(16).fill(0);
  const agentWeights = new Array(24).fill(0);
  agentWeights[0] = 1.2;
  agentWeights[12] = 0.4;
  const strategyModel = { weights: new Array(16).fill(0), bias: 1.1, sampleCount: 120 };
  const brain = {
    schema: 'encryptos.ml.brain.v2.multi_strategy',
    isRealTrainedModel: true,
    totalSamplesInDb: 400,
    winModel: { weights: zero16, bias: 0 },
    megaModel: { weights: zero16, bias: -2 },
    modelsByStrategy: {
      E2: { isDedicated: true, totalSamples: 120, winModel: strategyModel }
    },
    agentModel: { weights: agentWeights, bias: 0.4, sampleCount: 300, isActive: true },
    agentModelsByStrategy: {
      E2: {
        isDedicated: true,
        sampleCount: 100,
        winModel: { weights: new Array(24).fill(0).map((_, i) => i === 0 ? 1.5 : 0), bias: 0.5 }
      }
    }
  };
  assert.equal(bridge.setLiveBrain(brain), true);
  const pred = bridge.predictWithTrainedBrain(
    { symbol: 'SOLUSDT', rsi: 55, exp: 2, volRatio: 1.3 },
    { strategyKey: 'E2_PULLBACK', agentVotes: makeVotes() }
  );
  assert.equal(pred.strategyKey, 'E2');
  assert.equal(pred.strategySpecialistUsed, true);
  assert.equal(pred.agentVotesUsed, true);
  assert.equal(pred.agentModelSource, 'E2');
  assert.ok(pred.agentProbWinPct > 50);
  const unknown = bridge.predictWithTrainedBrain(
    { symbol: 'SOLUSDT', rsi: 55, exp: 2 },
    { strategyKey: 'UNKNOWN' }
  );
  assert.equal(unknown.strategyKey, null);
  assert.equal(unknown.strategySpecialistUsed, false);
  assert.equal(unknown.agentVotesUsed, false);
});

test('Mega Brain: contrato carrega antes dos motores e mantém bridge cache-busted', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const page of ['index.html', 'backtest.html', 'chart.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const contractAt = html.indexOf('mega-brain-contract.js?v=1.0.0');
    const engineAt = html.indexOf('backtest-engine.js?v=5.0.1');
    const bridgeAt = html.indexOf('ml-brain-bridge.js?v=5.0.2');
    assert.ok(contractAt >= 0 && engineAt >= 0 && bridgeAt >= 0, page + ' missing Mega Brain assets');
    assert.ok(contractAt < engineAt && engineAt < bridgeAt, page + ' script dependency order is invalid');
  }
});

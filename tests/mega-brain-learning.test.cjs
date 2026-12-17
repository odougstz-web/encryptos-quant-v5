'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const consensus = require('../js/ml/agent-consensus.js');
const trainer = require('../cloud-worker/ml-trainer.js');

function candles(count = 100) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i * 0.012 + Math.sin(i / 4) * 0.025;
    const open = close - 0.015;
    return {
      time: 1700000000 + i * 900,
      open,
      high: close + 0.08,
      low: open - 0.08,
      close,
      volume: 1000 + (i % 5) * 30,
      trades: 100 + (i % 3) * 5,
      takerBuyVol: 590
    };
  });
}

test('o avaliador compartilhado devolve 12 agentes e vetor 16D causal', () => {
  const bars = candles();
  const btc = bars.map((bar) => ({ ...bar, close: 50000 + (bar.time - bars[0].time) * 0.001 }));
  const audit = consensus.evaluateCandle12Agents(bars, 80, btc, { side: 'LONG' });

  assert.equal(audit.agents.length, 12);
  assert.deepEqual(audit.agents.map((agent) => agent.id), Array.from({ length: 12 }, (_, i) => `A${i + 1}`));
  assert.equal(audit.vec16.length, 16);
  assert(audit.vec16.every((value) => Number.isFinite(value) && Math.abs(value) <= 1));
});

test('ausência histórica de OI/LSR é marcada como indisponível, não como voto negativo', () => {
  const audit = consensus.evaluateCandle12Agents(candles(), 80, null, { side: 'LONG' });
  const evidence = consensus.compactAgentEvidence(audit);
  const byId = Object.fromEntries(evidence.votes.map((vote) => [vote.id, vote]));

  assert.equal(byId.A7.available, false);
  assert.equal(byId.A8.available, false);
  assert.equal(byId.A1.available, true);
  assert.equal(consensus.strategyBucketFromAudit({ triggerType: 'E1_SAIDA_BASE' }), 'E1_WAVE_START');
  assert.equal(consensus.strategyBucketFromAudit({ triggerType: 'E2_PULLBACK_RELOAD' }), 'E2_PULLBACK');
  assert.equal(consensus.strategyBucketFromAudit({ triggerType: 'E3_SWEEP_RECLAIM' }), 'E3_NEW_OPPORTUNITY');
  assert.equal(consensus.strategyBucketFromAudit({ triggerType: 'SEM_GATILHO' }), null);
});

test('confluências são agregadas por estratégia, voto e amostra OOS sem contar dado ausente', () => {
  const evidence = {
    triggerType: 'E1_SAIDA_BASE',
    votes: [
      { id: 'A1', vote: 'OK', available: true, observed: 'Base confirmada' },
      { id: 'A7', vote: 'WARN', available: false, observed: 'Sem OI histórico' }
    ]
  };
  const stats = trainer.summarizeAgentConfluence([
    { strategyKey: 'E1', agentAudit: evidence, y_win: 1, net_pct: 2, mfe_pct: 4, mae_pct: 0.5 },
    { strategyKey: 'E1', agentAudit: evidence, y_win: 0, net_pct: -1, mfe_pct: 1, mae_pct: 2 },
    { strategyKey: 'E2', agentAudit: { ...evidence, triggerType: 'E2_PULLBACK_RELOAD', votes: [
      { id: 'A1', vote: 'VETO', available: true, observed: 'Estrutura quebrada' }
    ] }, y_win: 0, net_pct: -2, mfe_pct: 0.4, mae_pct: 3 }
  ]);

  assert.equal(stats.sampleCount, 3);
  assert.equal(stats.strategies.E1.sampleCount, 2);
  assert.equal(stats.strategies.E1.agents.A1.byVote.OK.count, 2);
  assert.equal(stats.strategies.E1.agents.A1.byVote.OK.winRatePct, 50);
  assert.equal(stats.strategies.E1.agents.A1.byVote.OK.avgNetPct, 0.5);
  assert.equal(stats.strategies.E1.agents.A7.unavailable, 2);
  assert.equal(stats.strategies.E1.agents.A7.byVote.WARN.count, 0);
  assert.equal(stats.strategies.E2.agents.A1.byVote.VETO.winRatePct, 0);
});

test('páginas carregam o mesmo consenso antes do Master Audit', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const page of ['index.html', 'backtest.html', 'chart.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const helperIndex = html.indexOf('agent-consensus.js?v=1.0.0');
    const auditIndex = html.indexOf('master-audit-hub.js?v=1.0.1');
    assert(helperIndex >= 0 && auditIndex > helperIndex, `${page} must load shared agent consensus before the audit hub`);
    assert.match(html, /ml-brain-bridge\.js\?v=5\.0\.2/);
  }
});

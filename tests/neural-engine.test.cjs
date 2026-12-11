'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const engine = require('../js/strategy/backtest-engine.js');

test('otimização usa os métodos públicos estendidos do motor', () => {
  const originalCatalog = engine.getBaseRulesCatalog;
  const originalLive = engine.evaluateLiveStatus;
  let catalogCalls = 0, liveCalls = 0;
  try {
    engine.getBaseRulesCatalog = (...args) => { catalogCalls++; return originalCatalog(...args); };
    engine.evaluateLiveStatus = (...args) => { liveCalls++; return originalLive(...args); };
    const candles = Array.from({ length: 80 }, (_, i) => ({ time: 1700000000 + i * 900, open: 100 + i * .1, high: 101 + i * .1, low: 99 + i * .1, close: 100.5 + i * .1, volume: 1000 }));
    const result = engine.runFullOptimization({ symbol: 'ETHUSDT', tf: '15m', candles });
    assert.equal(result.ok, true);
    assert(catalogCalls > 0);
    assert.equal(liveCalls, 1);
  } finally {
    engine.getBaseRulesCatalog = originalCatalog;
    engine.evaluateLiveStatus = originalLive;
  }
});

test('cofre neural inicia e instala o hook no motor sem ReferenceError', async () => {
  const handlers = {};
  const mockEngine = { getBaseRulesCatalog: () => ({ longRules: [], all: [] }), evaluateLiveStatus: () => ({}) };
  const context = {
    console, setTimeout: () => 0, clearTimeout: () => {},
    document: { readyState: 'loading', addEventListener: (event, handler) => { handlers[event] = handler; }, getElementById: () => null, querySelectorAll: () => [] },
    EncryptosBacktestEngine: mockEngine, addEventListener: () => {}, location: { search: '' }, URLSearchParams
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('../js/ml/neural-pattern-vault.js'), 'utf8'), context);
  await handlers.DOMContentLoaded();
  assert.equal(mockEngine.__neural16DHooked, true);
  assert.equal(mockEngine.getBaseRulesCatalog('BTCUSDT').longRules[0].id, 'NEURAL_16D_MEGA_40_50');
});

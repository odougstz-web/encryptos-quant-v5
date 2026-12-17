'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const feature16 = require('../js/ml/feature-vec16.js');
const megaContract = require('../js/ml/mega-brain-contract.js');

function setup() {
  const listeners = {};
  const calls = [];
  const storage = new Map([
    ['eq_cloud_sync_cfg_v1', JSON.stringify({ enabled: true, dbUrl: 'https://example.test', authSecret: 'a+b' })]
  ]);
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.style = {};
      this.listeners = {};
      this.hidden = false;
      this.textContent = '';
      this.parentElement = {};
    }
    appendChild(child) { this.children.push(child); return child; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    addEventListener(type, fn) { this.listeners[type] = fn; }
    insertAdjacentElement(_, child) { elements[child.id] = child; }
    focus() {}
    querySelector() { return null; }
  }
  const elements = { 'btn-cloud-sync': new Element('button') };
  const document = {
    readyState: 'loading',
    hidden: false,
    body: new Element('body'),
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: text }),
    getElementById: id => elements[id] || null,
    addEventListener: (name, fn) => { listeners[name] = fn; }
  };
  const fetch = (url) => new Promise((resolve, reject) => calls.push({ url, resolve, reject }));
  const context = {
    document,
    fetch,
    setInterval: fn => { context.timer = fn; return 1; },
    clearInterval() {},
    addEventListener: (name, fn) => { listeners[name] = fn; },
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    },
    EncryptosFeature16: feature16,
    EncryptosMegaBrainContract: megaContract,
    Date, Number, String, Math, Array, Object, Boolean, RegExp, Map, Set, Promise,
    encodeURIComponent
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/ml/ml-brain-bridge.js'), 'utf8'), context);
  listeners.DOMContentLoaded();
  return {
    context,
    elements,
    calls,
    tick: () => context.timer(),
    setConfig: cfg => {
      storage.set('eq_cloud_sync_cfg_v1', JSON.stringify(cfg));
      listeners['eq:cloud-config-updated']();
    }
  };
}

const payload = {
  schema: 'encryptos.ml.brain.v2.multi_strategy',
  isRealTrainedModel: true,
  trainedAt: 1700000000000,
  totalSamplesInDb: 123,
  trainCount: 86,
  oosTestCount: 37,
  winModel: {
    oosAccuracyPct: 72,
    baseOosWinRatePct: 45,
    mlOosWinRatePct: 60,
    oosSelectedCount: 5,
    weights: new Array(16).fill(0.1),
    bias: 0
  },
  megaModel: { weights: new Array(16).fill(0), bias: -1 },
  modelsByStrategy: {
    E1: { isDedicated: true, totalSamples: 80, winModel: { weights: new Array(16).fill(0.2), bias: 0.2 } }
  },
  agentLearning: { active: false, sampleCount: 0, strategyCounts: { E1: 0, E2: 0, E3: 0 } }
};
const settle = () => new Promise(resolve => setImmediate(resolve));
const reply = (call, data) => call.resolve({ ok: true, json: async () => data });

test('carrega modelo real, exibe métricas e atualiza quando consulta novamente', async () => {
  const s = setup();
  assert.match(s.calls[0].url, /^https:\/\/example\.test\/encryptos_v5\/ml_brain_live\.json\?auth=a%2Bb$/);
  reply(s.calls[0], payload);
  await settle();
  assert.equal(s.context.EncryptosRealML.VERSION, '2.2.0');
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 123 • OOS 60%');
  s.tick();
  reply(s.calls[1], { ...payload, totalSamplesInDb: 130, winModel: { ...payload.winModel, oosAccuracyPct: 75, mlOosWinRatePct: 66 } });
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 130 • OOS 66%');
});

test('recarrega o modelo ao mudar configuração e respeita a desativação do cloud sync', async () => {
  const s = setup();
  s.setConfig({ enabled: true, dbUrl: 'https://new.example.test', authSecret: '' });
  assert.match(s.calls[1].url, /^https:\/\/new\.example\.test\/encryptos_v5\/ml_brain_live\.json$/);
  reply(s.calls[1], null);
  await settle();
  s.setConfig({ enabled: false, dbUrl: 'https://new.example.test' });
  assert.equal(s.calls.length, 2);
});

test('as três páginas carregam o contrato Mega Brain antes do motor e da ponte', () => {
  for (const page of ['index.html', 'backtest.html', 'chart.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const contractAt = html.indexOf('mega-brain-contract.js?v=1.0.0');
    const engineAt = html.indexOf('backtest-engine.js?v=5.0.1');
    const bridgeAt = html.indexOf('ml-brain-bridge.js?v=5.0.2');
    assert.ok(contractAt >= 0 && engineAt >= 0 && bridgeAt >= 0, page + ' missing ML assets');
    assert.ok(contractAt < engineAt && engineAt < bridgeAt, page + ' has invalid script order');
  }
});

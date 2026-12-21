'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  const listeners = {};
  const windowListeners = {};
  const calls = [];
  let timer;
  let config = { enabled: true, dbUrl: 'https://example.test', authSecret: 'a+b' };
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.listeners = {}; this.hidden = false; this.textContent = ''; }
    appendChild(child) { this.children.push(child); return child; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    addEventListener(type, fn) { this.listeners[type] = fn; }
    insertAdjacentElement(_, child) { elements[child.id] = child; }
    focus() {}
    querySelector(selector) { return selector === '[data-ml-content]' ? content : close; }
  }
  const elements = { 'btn-cloud-sync': new Element('button') };
  const content = new Element('div');
  const close = new Element('button');
  elements['btn-cloud-sync'].parentElement = new Element('header');
  elements['eq-ml-weights'] = content;
  const document = {
    readyState: 'loading', hidden: false, body: new Element('body'),
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: text }),
    getElementById: id => elements[id],
    addEventListener: (name, fn) => { listeners[name] = fn; }
  };
  const window = {
    EncryptosCloudSync: { getConfig: () => config },
    addEventListener: (name, fn) => { windowListeners[name] = fn; }
  };
  const fetch = url => new Promise((resolve, reject) => calls.push({ url, resolve, reject }));
  const context = { ...window, EncryptosFeature16: require('../js/ml/feature-vec16.js'), document, window, fetch, setInterval: fn => { timer = fn; }, Date, Number, String, Math, Array, encodeURIComponent };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/ml/ml-brain-bridge.js'), 'utf8'), context);
  listeners.DOMContentLoaded();
  return { elements, content, calls, tick: () => timer(), setConfig: cfg => { config = cfg; windowListeners['eq:cloud-config-updated'](); } };
}

const payload = {
  schema: 'encryptos.ml.brain.v1', isRealTrainedModel: true, trainedAt: 1700000000000,
  totalSamplesInDb: 123, trainCount: 86, oosTestCount: 37,
  featureNames: ['OI_Fluxo', '<img src=x>'],
  winModel: { oosAccuracyPct: 72, baseOosWinRatePct: 45, mlOosWinRatePct: 60, oosSelectedCount: 5, weights: [1.25, -0.5, ...Array(14).fill(0)] },
  megaModel: { weights: [0.25, -1, ...Array(14).fill(0)] }
};
const settle = () => new Promise(resolve => setImmediate(resolve));
const reply = (call, data) => call.resolve({ ok: true, json: async () => data });

test('lê modelo real, apresenta amostras, acurácia e todos os pesos, e atualiza em cada consulta', async () => {
  const s = setup();
  assert.match(s.calls[0].url, /ml_brain_live\.json\?auth=a%2Bb$/);
  reply(s.calls[0], payload);
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 123 • OOS 72%');
  const table = s.content.children.find(child => child.tag === 'table');
  assert.deepEqual(table.children[1].children.map(child => child.textContent), ['OI_Fluxo', '1.2500', '0.2500']);
  assert.equal(table.children[2].children[0].textContent, '<img src=x>');
  s.tick();
  reply(s.calls[1], { ...payload, totalSamplesInDb: 130, winModel: { ...payload.winModel, oosAccuracyPct: 75 } });
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 130 • OOS 75%');
  s.tick();
  s.calls[2].reject(new Error('offline'));
  await settle();
  assert.match(s.elements['btn-real-ml-audit'].title, /última leitura/);
});

test('indica ausência de modelo e descarta respostas da configuração anterior', async () => {
  const s = setup();
  s.setConfig({ enabled: true, dbUrl: 'https://new.example.test', authSecret: '' });
  reply(s.calls[1], null);
  await settle();
  reply(s.calls[0], payload);
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML — • OOS —%');
  assert.match(s.elements['btn-real-ml-audit'].title, /Aguardando publicação/);
  s.setConfig({ enabled: false, dbUrl: 'https://new.example.test' });
  assert.match(s.elements['btn-real-ml-audit'].title, /desativada/);
  assert.equal(s.calls.length, 2);
});

test('as três páginas carregam o encoder e o motor antes da ponte', () => {
  for (const page of ['index.html', 'backtest.html', 'chart.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const encoder = html.indexOf('js/ml/feature-vec16.js');
    const engine = html.indexOf('js/strategy/backtest-engine.js');
    const bridge = html.indexOf('js/ml/ml-brain-bridge.js');
    assert.ok(encoder >= 0 && engine > encoder && bridge > engine, page);
  }
});

test('invalid dimensions never activate live decisions, v3 is shown as observation only',async()=>{
 const s=setup();
 reply(s.calls[0],{...payload,winModel:{weights:[1,2]}});
 await settle();
 assert.equal(s.elements['btn-real-ml-audit'].textContent,'🧠 ML — • OOS —%');
 s.tick();
 reply(s.calls[1],{schema:'encryptos.ml.paper_cohort.v1',curationPolicyMode:'PAPER_V14_SHADOW',
   totalSamplesInDb:26,isRealTrainedModel:false});
 await settle();
 assert.equal(s.elements['btn-real-ml-audit'].textContent,'ML v3 · 26 em observação');
});

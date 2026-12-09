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
  const timers = new Map();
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
  const elements = { 'btn-cloud-sync': new Element('button'), 'eq-real-ml-modal': new Element('div'), 'eq-rml-close': new Element('button') };
  elements['btn-cloud-sync'].parentElement = {};
  const content = new Element('div');
  const close = new Element('button');
  const document = {
    readyState: 'loading', hidden: false, body: new Element('body'),
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: text }),
    getElementById: id => elements[id],
    addEventListener: (name, fn) => { listeners[name] = fn; }
  };
  const globals = {
    EncryptosCloudSync: { getConfig: () => config },
    addEventListener: (name, fn) => { windowListeners[name] = fn; }
  };
  const fetch = url => new Promise((resolve, reject) => calls.push({ url, resolve, reject }));
  const context = { ...globals, document, fetch, setInterval: (fn, period) => timers.set(period, fn), Date, Number, String, Math, Array, encodeURIComponent };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/ml-brain-bridge.js'), 'utf8'), context);
  listeners.DOMContentLoaded();
  return { elements, calls, open: () => context.EncryptosRealML.openAuditModal(), tick: () => timers.get(15000)(), setConfig: cfg => { config = cfg; windowListeners['eq:cloud-config-updated'](); } };
}

const payload = {
  schema: 'encryptos.ml.brain.v1', vectorVersion: 'encryptos.engine16.v2', isRealTrainedModel: true, trainedAt: 1700000000000,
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
  s.open();
  const details = s.elements['eq-real-ml-modal'].innerHTML;
  assert.match(details, /OI_Fluxo: Win 1\.2500 · Mega 0\.2500/);
  assert.match(details, /&lt;img src=x&gt;: Win -0\.5000 · Mega -1\.0000/);
  assert.match(details, /Dimensão 16/);
  s.tick();
  reply(s.calls[1], { ...payload, totalSamplesInDb: 130, winModel: { ...payload.winModel, oosAccuracyPct: 75 } });
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 130 • OOS 75%');
  s.tick();
  s.calls[2].reject(new Error('offline'));
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML 130 • OOS 75%');
});

test('indica ausência de modelo e descarta respostas da configuração anterior', async () => {
  const s = setup();
  s.setConfig({ enabled: true, dbUrl: 'https://new.example.test', authSecret: '' });
  reply(s.calls[1], null);
  await settle();
  reply(s.calls[0], payload);
  await settle();
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML Off');
  s.setConfig({ enabled: false, dbUrl: 'https://new.example.test' });
  assert.equal(s.elements['btn-real-ml-audit'].textContent, '🧠 ML Off');
  assert.equal(s.calls.length, 2);
});

test('as três páginas carregam a ponte imediatamente após o motor', () => {
  for (const page of ['index.html', 'backtest.html', 'chart.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    assert.match(html, /<script src="\.\/js\/backtest-engine\.js\?v=3\.10\.0"><\/script>\s*<script src="\.\/js\/ml-brain-bridge\.js\?v=2\.2\.0"><\/script>/);
  }
});

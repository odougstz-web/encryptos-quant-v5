'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const positions = require('../js/ui/desk-positions');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');

test('Carbon X mounts once per workspace with a single market and position panel',()=>{
  for(const name of ['desk','chart','index','mobile','signals-db','backtest']){
    const html = read(name+'.html');
    assert.equal(html.match(/css\/carbon-x\.css/g)?.length,1,name);
    assert.match(html,/data-cx="/);
  }
  const desk = read('desk.html');
  for(const id of ['cx-watch','cx-timeline','cx-detail','dc-chart','dc-paper','ledgerRows','fullChart','btnCfg'])
    assert.equal(desk.split('id="'+id+'"').length,2,id);
  assert.doesNotMatch(read('js/ui/carbon-x.js'),/\b(fetch|WebSocket|setInterval|XMLHttpRequest)\b/);
});

test('Paper preserves negative ROE, position identity, levels and close permission',()=>{
  const p = {id:'p1',symbol:'AAAUSDT',tf:'5m',cloud:true,status:'OPEN',stage:2,entry:20,stop:19.5,roe:-4.8,mfe:null};
  const html = positions.rowHtml(p,{price:String,close:true,expanded:new Set(['p1']),live:true});
  assert.match(html,/data-position-key="p1" open/);
  assert.match(html,/data-tone="loss">-4\.8/);
  assert.match(html,/Escada 2\/4/);
  assert.match(html,/data-dp-close="AAAUSDT"/);
  assert.match(html,/data-live-position="p1"/);
  assert.doesNotMatch(positions.rowHtml(p,{price:String,close:false}),/data-dp-close/);
});

test('Watch preserves native order, applies local filters and rejects stale or future ranks',()=>{
  const element = () => ({
    dataset:{}, children:[], append(...nodes){this.children.push(...nodes)},
    replaceChildren(...nodes){this.children=nodes}, setAttribute(){},querySelector(){return null}
  });
  const ids = {};
  const document = {addEventListener(){},createElement:element,getElementById:id=>ids[id]??=element()};
  const window = {EncryptosDeskPositions:positions};
  vm.runInNewContext(read('js/ui/carbon-x.js'),{window,document});
  const update = window.CarbonX.watch(()=>{});
  const [tabs,,list] = ids['cx-watch'].children;
  const now = Date.now();
  const rows = [{symbol:'BUSDT',engine:'E2',score:10,ts:now},{symbol:'AUSDT',engine:'E1',score:90,ts:now}];
  const data = {rows,tf:'5m',current:'BUSDT',scanned:[],coins:{BUSDT:{'oi_trend:5m':false,'range_level:15m':0}}};
  update(data);
  assert.equal(ids['cx-range'].textContent,'R0');
  assert.equal(ids['cx-oi'].textContent,'—');
  assert.equal(list.children[0].dataset.asset,'BUSDT');
  tabs.children[1].onclick();
  assert.equal(list.children.length,1);
  assert.equal(list.children[0].dataset.asset,'AUSDT');
  tabs.children[0].onclick();
  for(const asOf of [now,now-121000,now+60000]){
    update({...data,rows:[],radar:{sweepContext:{asOf,bySymbol:{BUSDT:{rank5:2},AUSDT:{rank5:1}}}}});
    assert.equal(list.children[0].dataset.asset,asOf===now?'AUSDT':undefined);
  }
});

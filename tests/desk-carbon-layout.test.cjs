'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('desk.html');
const body=html.split('<body')[1].split('<script')[0];
const css=read('css/desk-carbon.css');
const ids=Array.from(body.matchAll(/\bid="([^"]+)"/g), match=>match[1]);

test('Carbon workspaces preserve control, feed, canvas and config mounts without duplicate IDs',()=>{
  assert.equal(ids.length,new Set(ids).size);
  for(const id of ['marketConn','cloudConn','runModePill','btnBotTgToggle','btnAutoRadar','btnCfg','bigBal',
    'signalHud','deskLenses','tkStrip','rankReason','rankText','lensSel','copyRanking','fullChart',
    'tvMount','chStage','ltbCanvas','agNodes','agSvg','coreHub','ledgerRows','eqCanvas','lgList',
    'obBody','lqBody','ndBody','btnScale','btnJarvis','btnModeSim','workerLine','serviceHealth','cfgBg',
    'btnPauseBot','btnCloseAll','btnSaveCfg','fbVerifyLine','cFbSec']) {
    assert.ok(ids.includes(id),id);
  }
  assert.match(html, /href="\.\/css\/desk-carbon\.css\?v=1\.0\.3"/);
  assert.match(css, /--grn:#38ff98;--amb:#ffab5c;--red:#ff5d76/);
  assert.match(css, /\.dc-market-grid\s*\{display:grid;grid-template-columns:/);
  assert.match(css, /@media\(max-width:700px\)/);
  assert.match(css, /#chStage \{min-height:230px;flex:1 0 230px;/);
  const rail=body.match(/<nav class="dc-rail"[\s\S]*?<\/nav>/)[0];
  for(const id of ['dc-chart','dc-radar','dc-audit','dc-paper','dc-flow','configSyncPanel']) {
    assert.ok(ids.includes(id));
    assert.ok(rail.includes('href="#'+id+'"'));
  }
  const tabs=[...body.matchAll(/data-cfg-tab="([^"]+)"[^>]+role="tab" id="dc-tab-\1" aria-controls="dc-pane-\1"/g)];
  const panes=[...body.matchAll(/data-cfg-pane="([^"]+)"[^>]+role="tabpanel" id="dc-pane-\1" aria-labelledby="dc-tab-\1"/g)];
  assert.equal(tabs.length,9);
  assert.deepEqual(tabs.map(m=>m[1]),panes.map(m=>m[1]));
  for (const id of ['cRiskPct','cUseLearnedTf','cOnlyAlpha','cUnlimitedPaperEntries','cMaxHold','cTak','cFbSec']) assert.ok(ids.includes(id),id);
});

test('actual Desk tab handlers keep one selected tab and move focus from keyboard',()=>{
  const prefix=html.indexOf('  function setCfgTab(key)');
  const suffix=html.indexOf('  async function toggleBotFromRemoteState()',prefix);
  assert.ok(prefix>=0&&suffix>prefix);
  const keys=['geral','risco','estrategias','lab','bots','posicoes','firebase','telegram','visual'];
  const make=(key,i,type)=>({
    active:i===0,selected:i===0?'true':'false',
    focus(){this.focused=true;},
    getAttribute(name){return name==='aria-selected'?this.selected:key;},
    setAttribute(name,value){if(name==='aria-selected')this.selected=value;},
    classList:{toggle(_,value){(type==='tab'?tabs:panes)[i].active=value;}}
  });
  const tabs=keys.map((key,i)=>make(key,i,'tab'));
  const panes=keys.map((key,i)=>make(key,i,'pane'));
  const actions={style:{}};let loads=0;
  vm.runInNewContext(html.slice(prefix,suffix),{strategyLabUI:{load(){loads++;}},document:{querySelector:()=>actions,querySelectorAll:sel=>sel==='[data-cfg-tab]'?tabs:panes}});
  assert.equal(tabs[0].tabIndex,0);
  let prevented=false;
  tabs[0].onkeydown({key:'End',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(tabs[8].focused,true);
  assert.equal(tabs[8].selected,'true');
  assert.equal(panes[8].active,true);
  tabs[8].onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.deepEqual(tabs.map(t=>t.tabIndex),[0,-1,-1,-1,-1,-1,-1,-1,-1]);
  assert.deepEqual(panes.map(p=>p.active),[true,false,false,false,false,false,false,false,false]);
  tabs[3].onclick();assert.equal(loads,1);assert.equal(actions.style.display,'none');
  tabs[0].onclick();assert.equal(actions.style.display,'');
});

test('legacy context has a separate collapsed mount and does not precede chart/Radar',()=>{
  const panel=body.match(/<details class="dc-section dc-context" id="dc-context">[\s\S]*?<\/details>/)[0];
  assert.match(panel,/<main id="dc-context-host" role="presentation"><\/main>/);
  assert.equal((body.match(/<main\b/g)||[]).length,1);
  assert.ok(body.indexOf('id="dc-chart"')<body.indexOf('id="dc-context"'));
  assert.ok(body.indexOf('id="dc-radar"')<body.indexOf('id="dc-context"'));
  assert.match(body,/<div id="dc-fractal-slot"><\/div>/);
  assert.match(html,/querySelector\('\.desk-root'\)\.inert=true/);
  assert.match(css,/overflow-y:auto/);
});

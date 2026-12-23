'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const css=read('css/stash-terminal.css');
test('Stash layer is scoped to the existing Radar and Desk and loads after their base themes',()=>{
  const radar=read('index.html'),desk=read('desk.html');
  for(const [html,base] of [[radar,'index-carbon.css'],[desk,'desk-positions.css']]){
    assert.equal((html.match(/css\/stash-terminal\.css\?v=1/g)||[]).length,1);
    assert.ok(html.indexOf(base)<html.indexOf('stash-terminal.css'));
  }
  for(const page of ['mobile.html','chart.html','backtest.html'])assert.ok(!read(page).includes('stash-terminal.css'));
  const visibleCss=css.replace(/\.dp-analysis:not\(\[open\]\) \.dp-analysis-body \{display: none;\}/,'');
  assert.doesNotMatch(visibleCss,/\bdisplay\s*:\s*none\b|\bvisibility\s*:\s*hidden\b|\bpointer-events\s*:\s*none\b/);
  assert.match(css,/repeat\(auto-fit,minmax\(min\(100%,320px\),1fr\)\)/);
  assert.match(css,/@media \(min-width: 1140px\)[\s\S]*?grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/\.dp-position-status\s*\{[\s\S]*?white-space: normal/);
});
test('Paper controls, current-price and ROE mounts remain present in the source renderer',()=>{
  const js=read('js/ui/desk-positions.js');
  for(const name of ['dp-analysis','data-dp-close','data-live-price','data-live-roe','dp-position-status','dp-roe','dp-bars'])assert.ok(js.includes(name),name);
  const radar=read('js/ui/super-ensemble-panel.js');
  for(const name of ['data-se-pick-sym','data-se-tf','eq-se-btn-autoexec','data-se-12pts','data-se-c3','eq-se-card5','data-se-timeline'])assert.ok(radar.includes(name),name);
});

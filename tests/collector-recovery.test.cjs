'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createCollectorRecovery}=require('../cloud-worker/collector-recovery');
const fs=require('node:fs');
const path=require('node:path');

test('missing batches allow full hydration and only one recovery until fresh data return',()=>{
  const r=createCollectorRecovery();
  r.observe(false,1000);
  for(let t=3000;t<121000;t+=2000){
    r.observe(false,t);assert.equal(r.shouldReload(t),false);
  }
  assert.equal(r.shouldReload(121000),true);
  r.markReload();
  for(let t=122000;t<7200000;t+=2000){
    r.observe(false,t);assert.equal(r.shouldReload(t),false);
  }
  assert.equal(r.status(7200000).state,'WAITING_AFTER_RELOAD');
  r.observe(true,7200000);
  assert.equal(r.status(7200000).state,'HEALTHY');
  r.observe(false,7202000);
  assert.equal(r.shouldReload(7321999),false);
  assert.equal(r.shouldReload(7322000),true);
});

test('scheduled maintenance leaves healthy panel and existing snapshot alone',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../cloud-worker/collector.js'),'utf8');
  const maintenance=source.slice(source.indexOf('async function performTwoHourCleanup'),source.indexOf('async function recoverPanelOnce'));
  assert.doesNotMatch(maintenance,/\b(?:goto|reload)\s*\(|['"]DELETE['"]/);
  assert.doesNotMatch(source,/emptyStreak/);
  assert.match(source,/await sleep\(INITIAL_HYDRATION_SEC \* 1000\)/);
  assert.match(source,/recovery\.markReload\(\);\s*try \{ await recoverPanelOnce/);
  assert.match(source,/panelReady \? await triggerPanelJsonModalAndCapture/);
});

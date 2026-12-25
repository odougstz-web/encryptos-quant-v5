'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createPaperRuntimeHealth}=require('../cloud-worker/paper-runtime-health');
test('runtime health is diagnostic and resets only the measured interval',()=>{
 let t=1000,enabled=0,disabled=0,reset=0;
 const histogram={count:5,max:17000000000,percentile:n=>{assert.equal(n,99);return 22000000;},
 enable(){enabled++},disable(){disabled++},reset(){reset++;this.count=0}};
 const monitor=createPaperRuntimeHealth({now:()=>t,makeHistogram:()=>histogram});
 t=2000;const sample=monitor.snapshot();assert.equal(sample.eventLoopMaxMs,17000);
 assert.equal(sample.eventLoopP99Ms,22);assert.equal(sample.sampledSince,1000);assert.equal(sample.observedAt,2000);
 assert.equal(sample.samples,5);assert.equal(sample.node,process.version);
 t=3000;const empty=monitor.snapshot();assert.equal(empty.eventLoopMaxMs,null);assert.equal(empty.sampledSince,2000);
 monitor.close();assert.deepEqual([enabled,disabled,reset],[1,1,2]);
});
test('collector uses the same stable native WebSocket Node line as both recorders',()=>{
 const cloud=fs.readFileSync('.github/workflows/cloud-collector.yml','utf8'),recorder=fs.readFileSync('.github/workflows/paper-usdm-recorder.yml','utf8');
 assert.match(cloud,/node-version: '22'/);assert.match(recorder,/node-version: '22'/);
 assert.doesNotMatch(cloud,/--experimental-websocket/);
 assert.match(cloud,/PAPER_USDM_STREAM_ENABLED=true node/);
});

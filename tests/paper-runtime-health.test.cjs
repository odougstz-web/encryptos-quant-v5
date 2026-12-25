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

test('profile summaries expose bounded source labels and counts, never full paths or sample payload',()=>{
 const {summarizeProfile}=require('../cloud-worker/paper-runtime-health');
 const result=summarizeProfile({nodes:[{id:1,callFrame:{url:'file:///private/worker/cloud-worker/paper-usdm-stream.js',functionName:'closedCount',lineNumber:12}},{id:2,callFrame:{url:'file:///private/unrelated/secret.js',functionName:'(idle)',lineNumber:-1}}],
 samples:[1,1,2],timeDeltas:[10000,10000,500000]},123,{user:1200,system:800},100);
 assert.equal(result.top[0].file,'paper-usdm-stream.js');assert.equal(result.top[0].count,2);assert.equal(result.top[1].file,'runtime-or-external');assert.equal(result.maxSampleGapMs,500);assert.equal(result.cpuMs,2);
 assert.doesNotMatch(JSON.stringify(result),/private\/|secret\.js|timeDeltas/);
});
test('phase telemetry measures wall and cpu without modifying the cycle',()=>{
 let t=1000;const h={count:1,max:1000000,percentile:()=>1000000,enable(){},disable(){},reset(){}};
 const runtime=createPaperRuntimeHealth({now:()=>t,makeHistogram:()=>h});runtime.startCycle();
 t=2000;runtime.phase('FUNNEL');t=2500;
 const sample=runtime.snapshot();runtime.close();assert.deepEqual(sample.phases.map(p=>[p.name,p.wallMs]),[['LOAD_LEDGER',1000],['FUNNEL',500]]);
 assert.ok(sample.cpuMs>=0);assert.equal(sample.profileState,'DISABLED');
});

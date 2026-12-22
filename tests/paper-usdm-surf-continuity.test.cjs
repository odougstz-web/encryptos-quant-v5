'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createPaperUsdmStream}=require('../cloud-worker/paper-usdm-stream');
const {readSurfStructure}=require('../cloud-worker/paper-structural-surf');
const M=60000,F=5*M,Q=15*M,T=Date.UTC(2026,0,1,12), now=T+1000;
const immediate=()=>new Promise(r=>setImmediate(r));
const fake=()=>({readyState:1,addEventListener(){},send(){},close(){}});
const pack=(t,step)=>[t,t+step-1,t+step,t+step+1,100,102,99,101,100,10000,5500,100];
const seq=(width,n)=>Object.fromEntries(Array.from({length:n},(_,i)=>[i,pack(T-(i+1)*width,width)]));
test('native 5m ring keeps 12 hours and reconstructs all 44 complete 15m bars, including an old slot on migration',async()=>{
 const s=createPaperUsdmStream({recordedTfs:['5m','15m'],warmTfs:['5m','15m'],now:()=>now,makeSocket:fake,
   read:async()=>({'5m':seq(F,144)})});
 s.updateSymbols(['AUSDT']);await immediate();
 assert.equal(s.closedWindow('AUSDT','5m',144,now).length,144);
 assert.equal(s.closedWindow('AUSDT','15m',44,now).length,44);
 assert.equal(readSurfStructure(s,'AUSDT',now).length,48);
 assert.equal(s.status().historyByTf['15m'].ready,1);
 assert.equal(s.window('AUSDT','5m',45,now).length,0,'history never creates live quote');
});
test('older 15m gap above sixteen recent candles is recovered for managed open symbols outside the roster',async()=>{
 const calls=[];
 const old=seq(Q,44);delete old[24];
 const tape=createPaperUsdmStream({recordedTfs:['5m','15m'],warmTfs:['5m','15m'],backupFrames:['15m'],
   now:()=>now,makeSocket:fake,read:async path=>path.endsWith('/OPENUSDT')?{'15m':old}:null,
   backupRead:async(sym,tf)=>{calls.push([sym,tf]);return sym==='OPENUSDT'?[{missing:pack(T-25*Q,Q)}]:[{}];}});
 tape.updateSymbols(['RADARUSDT'],['OPENUSDT']);await immediate();
 assert.equal(tape.closedWindow('OPENUSDT','15m',44).length,24);
 await tape.recoverFrameBackup();
 assert.deepEqual(calls[0],['OPENUSDT','15m']);
 assert.equal(tape.closedWindow('OPENUSDT','15m',44).length,44);
 assert.equal(tape.status().nativeSymbols,1);
 assert.equal(tape.status().multiFrameBackup.managedSymbols,1);
});
test('restore older 5m from independent recorder into new ring without overwriting old slots or making a trade mark',async()=>{
 const seen=[];
 const tape=createPaperUsdmStream({recordedTfs:['5m','15m'],warmTfs:['5m','15m'],backupFrames:['5m'],now:()=>now,makeSocket:fake,
   read:async()=>({'5m':seq(F,64)}),
   backupRead:async()=>[seq(F,144)],write:async(path,changes)=>seen.push(changes)});
 tape.updateSymbols(['AUSDT']);await immediate();
 await tape.recoverFrameBackup();await tape.flush(true);
 assert.equal(tape.closedWindow('AUSDT','5m',144).length,144);
 assert.equal(tape.closedWindow('AUSDT','15m',44).length,44);
 assert.ok(Object.keys(seen[0]).every(k=>k.includes('/5m/ring144_')));
 assert.equal(tape.window('AUSDT','5m',45).length,0);
});

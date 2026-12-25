'use strict';
// Read-only event loop delay diagnostics. Never feed this into decisions or
// change market timestamps. The monitor windows reset after publication.
const {monitorEventLoopDelay}=require('node:perf_hooks');
function createPaperRuntimeHealth({now=Date.now,makeHistogram=()=>monitorEventLoopDelay({resolution:20})}={}){
  const histogram=makeHistogram();
  let since=now();
  histogram.enable();
  const ms=n=>Number.isFinite(n)&&n>=0?Math.round(n/1e6*100)/100:null;
  function snapshot(){
    const at=now(),count=Number(histogram.count)||0;
    const value={node:process.version,websocket:typeof WebSocket==='function'?'AVAILABLE':'UNAVAILABLE',
      observedAt:at,sampledSince:since,samples:count,
      eventLoopMaxMs:count?ms(histogram.max):null,eventLoopP99Ms:count?ms(histogram.percentile(99)):null};
    histogram.reset();since=at;return value;
  }
  return {snapshot,close:()=>histogram.disable()};
}
module.exports={createPaperRuntimeHealth};

'use strict';
const M=60000;
// Keep an independent coverage record, rather than treating the execution
// cursor as proof that all older minutes were observed. Recovered historical
// data is observation only after the execution cursor progressed.
function reconcileExitCoverage(w,tape,all,now){
 const openMs=Math.max(Number(w.openedSec||0)*1000+999,Number(w.paperSurfOpenedAt||0));
 const expected=Math.max(Math.ceil(openMs/M)*M,Number(w.paperSurfClosedThrough||0));
 const end=Math.floor(now/M)*M;
 if(!Number.isSafeInteger(expected)||expected<=0||expected>end)return null;
 const prev=w.paperSurfCoverage;
 const intervals=Array.isArray(prev?.unresolved)?prev.unresolved.filter(g=>Number.isSafeInteger(g.from)&&Number.isSafeInteger(g.through)&&g.from<=g.through):[];
 // Detect actual missing closes using the bounded independently observed
 // history. Stop/partial processing has its own cursor and remains forward.
 const starts=new Set([...(all||[]),...(tape?.closed||[])].filter(b=>b.marketSymbol===w.symbol&&b.marketTf==='1m'&&b.marketSource==='BINANCE_USDM'&&
    Number.isSafeInteger(b.marketOpenTimeMs)&&b.marketCloseTimeMs===b.marketOpenTimeMs+M-1&&b.marketObservedAtMs>b.marketCloseTimeMs&&b.marketObservedAtMs<=now).map(b=>b.marketOpenTimeMs));
 const floor=Math.max(expected,end-320*M);
 if(expected<floor)intervals.push({from:expected,through:floor-M});
 let pending=null;
 for(let t=floor;t<end;t+=M){
  if(!starts.has(t)){if(!pending)pending={from:t,through:t};else pending.through=t;}
  else if(pending){intervals.push(pending);pending=null;}
 }
 if(pending)intervals.push(pending);
 const merged=[];
 for(const g of intervals.sort((a,b)=>a.from-b.from)){
  const last=merged.at(-1);
  if(last&&g.from<=last.through+M)last.through=Math.max(last.through,g.through);
  else merged.push({...g});
 }
 // Bounded lifetime. We cannot infer missed fills from newly recovered bars,
 // or retain an unbounded list. A range outside the ring remains explicitly
 // unresolved, not falsely verified; only current exact prices can execute.
 const unresolved=[];
 const previous=Array.isArray(prev?.unresolved)?prev.unresolved:[];
 const recovered=[...starts].filter(t=>previous.some(g=>g.from<=t&&t<=g.through)).length;
 const known=[...starts].sort((a,b)=>a-b);
 for(const g of merged){
  let from=g.from;
  for(const t of known){
   if(t<from||t>g.through)continue;
   if(t>from)unresolved.push({from,through:t-M});
   from=t+M;
  }
  if(from<=g.through)unresolved.push({from,through:g.through});
 }
 if(unresolved.length>8){
  const spill=unresolved.splice(7);unresolved.push({from:spill[0].from,through:spill.at(-1).through});
 }
 const first=tape?.closed?.[0]?.marketOpenTimeMs;
 const bypass=Number.isSafeInteger(first)&&first>expected&&expected<end?
   {from:Math.min(prev?.bypassed?.from??expected,expected),through:Math.max(prev?.bypassed?.through??expected,first-M)}:prev?.bypassed;
 if(!prev&&!unresolved.length&&!bypass)return null;
 const count=(prev?.observedRecoveryCount||0)+recovered;
 const state=unresolved.length?'HISTORY_GAP':'RECOVERED_OBSERVATION_ONLY';
 // RTDB strips nulls and empty arrays; compare normalized fields so
 // a fully recovered receipt does not provoke repeated writes.
 if(prev?.state===state&&JSON.stringify(prev.unresolved||[])===JSON.stringify(unresolved)&&
   (prev.observedRecoveryCount||0)===count&&JSON.stringify(prev.bypassed||null)===JSON.stringify(bypass||null))return prev;
 return {version:1,state,...(unresolved.length?{unresolved,unresolvedFromMs:unresolved[0].from,unresolvedThroughMs:unresolved.at(-1).through}:{}),
  ...(bypass?{bypassed:bypass}:{}),observedRecoveryCount:count,checkedAt:now};
}
module.exports={reconcileExitCoverage};

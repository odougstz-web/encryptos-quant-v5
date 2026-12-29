'use strict';
// Admission is deliberately narrower than the ledger's independent financial
// check. Deferred observations do not run a later frame in the same cycle.
function canBatchObservation(current,next,steps){
 if(!current||!next||!Array.isArray(steps)||!steps.length||
   steps.some(s=>!s.ok||s.close||s.events?.length||Number(s.realizedDeltaUsd||0)!==0))return false;
 const fields=['entry','stop','qtyInitial','qtyOpen','remainingQty','remWeight','remainingFraction','partialStage','realizedUsd','marginUsd','leverage','initialStop'];
 return fields.every(k=>current[k]===next[k])&&
   !!current.beLocked===!!next.beLocked&&!!current.targetTouched===!!next.targetTouched&&
   current.paperAdaptiveBe===next.paperAdaptiveBe&&
   JSON.stringify(current.partials||[])===JSON.stringify(next.partials||[])&&
   JSON.stringify(current.paperNetProtection||null)===JSON.stringify(next.paperNetProtection||null);
}
function createObservationBatch(ledger,log=()=>{}){
 const rows=[];
 function enqueue(id,current,next,options){
  if(rows.some(r=>r.id===id))return false;
  rows.push({id,current,next,options});return true;
 }
 async function flush(){
  if(!rows.length)return {queued:0,written:0,rejected:0};
  let skipped=0;
  const queued=rows.splice(0),rejected=(r,reason)=>{skipped++;log(r.id,reason);};
  try{
   const result=await ledger.updatePaperObservations(queued.map(({id,next,options})=>({id,position:next,options})));
   for(const row of queued){
    const ack=result?.results?.find(r=>r.id===row.id);
    if(!ack?.ok||!Number.isSafeInteger(ack.position?.snapshotRevision)){
     rejected(row,ack?.reason||'Observação Paper não confirmada');continue;
    }
    row.next.__paperExitSnapshotRevision=ack.position.snapshotRevision;
    Object.assign(row.current,row.next);
   }
  }catch(error){for(const row of queued)rejected(row,error?.message||String(error));}
  return {queued:queued.length,written:queued.length-skipped,rejected:skipped};
 }
 return {enqueue,flush};
}
module.exports={canBatchObservation,createObservationBatch};

'use strict';
// PAPER side effects only: canonical Ledger decisions must not wait for Telegram.
// FIFO, bounded RAM, explicit uncertainty and no automatic retry of ambiguous sends.
function createPaperNoticeQueue({send,now=Date.now,limit=256,onIssue=()=>{}}={}){
  if(typeof send!=='function'||!Number.isSafeInteger(limit)||limit<1||limit>256)throw new TypeError('notice queue');
  let pending=[],inFlight=null,active=false,accepted=0,sent=0,failed=0,unknown=0,dropped=0,lastAttemptAt=null;
  const status=()=>({mode:'BEST_EFFORT_FIFO',pending:pending.length+(active?1:0),accepted,sent,failed,unknown,dropped,lastAttemptAt});
  const issue=kind=>{try{onIssue(kind);}catch(_){}};
  function flush(){
    if(inFlight)return inFlight;
    // Run outside the caller's execution stack, including synchronous transport errors.
    inFlight=Promise.resolve().then(async()=>{
      while(pending.length){
        const message=pending.shift();active=true;lastAttemptAt=now();
        try{
          const result=await send(message);
          if(result?.ok===true&&Number.isSafeInteger(Number(result.messageId))&&Number(result.messageId)>0)sent++;
          else if(result?.uncertain||result?.ok===true){unknown++;issue('DELIVERY_UNKNOWN');}
          else{failed++;issue('DELIVERY_FAILED');}
        }catch(_){unknown++;issue('DELIVERY_UNKNOWN');}
        finally{active=false;}
      }
    }).finally(()=>{inFlight=null;if(pending.length)void flush();});
    return inFlight;
  }
  function enqueue(message){
    if(typeof message!=='string'||!message)return false;
    if(pending.length+(active?1:0)>=limit){dropped++;issue('QUEUE_FULL');return false;}
    pending.push(message);accepted++;void flush();return true;
  }
  async function handoff(timeoutMs=12500){
    let timer;
    try{await Promise.race([flush(),new Promise(resolve=>{timer=setTimeout(resolve,timeoutMs);})]);}
    finally{clearTimeout(timer);}
    return status();
  }
  return {enqueue,flush,status,handoff};
}
module.exports={createPaperNoticeQueue};

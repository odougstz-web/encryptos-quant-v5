'use strict';
// Same-cycle alignment of two native inputs; no network or timestamp replacement.
function createPaperBoundarySync({readSnapshot,lookup,readTape,sleep,now=Date.now,waitMs=3500,stepMs=350}) {
  let deadline=null,cachedTs=null,cachedSnapshot=null;
  return async function align({symbol,tf,paper,coin,candidate}) {
    const old=coin?.__paperInputs?.asOfMs, open=paper?.rows?.at(-1)?.marketOpenTimeMs;
    const at=now();
    if(tf!=='5m'||paper?.audit?.failure||!Number.isSafeInteger(old)||!Number.isSafeInteger(open)||
        open%300000!==0||old>=open||open-old>45000||at<open||at-open>45000) return null;
    if(deadline===null)deadline=at+waitMs;
    for(;;) {
      const snap=readSnapshot(),observed=now(),ts=snap?.ts;
      if(Math.floor(observed/300000)*300000!==open)return null;
      if(Number.isSafeInteger(ts)&&ts>=open&&ts<=observed&&observed-ts<=120000) {
        if(cachedTs!==ts){cachedTs=ts;cachedSnapshot=lookup(snap);}
        const picked=cachedSnapshot?.get?.(symbol);
        if(!picked||picked.candidate?.bucket!==candidate?.bucket||picked.candidate?.subBotId!==candidate?.subBotId||
            picked.coin?.__paperInputs?.asOfMs!==ts)return null;
        const freshTape=readTape(symbol,tf);
        if(freshTape?.audit?.failure||freshTape?.rows?.at(-1)?.marketOpenTimeMs!==open)return null;
        return {paper:freshTape,coin:picked.coin,candidate:picked.candidate,
          receipt:{status:'REALIGNED',previousSnapshotMs:old,snapshotMs:ts,candleOpenMs:open}};
      }
      const remaining=deadline-now();
      if(remaining<=0)return null;
      await sleep(Math.min(stepMs,remaining));
    }
  };
}
module.exports={createPaperBoundarySync};

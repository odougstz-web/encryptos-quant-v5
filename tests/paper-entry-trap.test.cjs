'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {inspectEntryTrap}=require('../cloud-worker/paper-entry-trap');
const M=60000,W=5*M,T=Date.UTC(2026,0,1,12),symbol='TESTUSDT',now=T+2*M+1000;
const bar=(t,w,o,h,l,c)=>({marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:w===M?'1m':'5m',
  marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+w-1,marketObservedAtMs:t+w,
  open:o,high:h,low:l,close:c});
const stable=Array.from({length:4},(_,i)=>bar(T-(5-i)*W,W,101,105,100,103));
const exec=(five,one,price)=>inspectEntryTrap({symbol,now,price,stream:{closedWindow:(s,tf)=>tf==='5m'?five:one}});
test('a completed loss of local 5m floor avoids chasing an unrecovered drop',()=>{
 const drop=[...stable,bar(T-W,W,102,103,97,98)];
 const one=[bar(T+M,M,98,100.1,97.5,99)];
 assert.equal(exec(drop,one,99).kind,'FLOOR_LOST');
 assert.equal(exec(drop,one,100.2).defer,true,'live wick is not a confirmed reclaim');
});
test('a real sweep reclaim or the first 1m close back above floor is not blocked by the new filter',()=>{
 const wick=[...stable,bar(T-W,W,102,103,97,101)];
 assert.equal(exec(wick,[],101).defer,false);
 const drop=[...stable,bar(T-W,W,102,103,97,98)];
 const one=[bar(T+M,M,98,102,97.5,101)];
 assert.equal(exec(drop,one,101.2).status,'RECLAIMED');
 assert.equal(exec(drop,one,99).defer,true,'price lost level again');
});
test('a valid 5m breakout retest is not a trap; closing below the actual breakout low is',()=>{
 const before=Array.from({length:4},(_,i)=>bar(T-(6-i)*W,W,101,105,100,103));
 const cross=bar(T-2*W,W,104,109,103,108);
 const retest=bar(T-W,W,107,108,104,106);
 assert.equal(exec([...before,cross,retest],[],106).defer,false);
 const failed=bar(T-W,W,108,109,101,102);
 assert.equal(exec([...before,cross,failed],[],102).kind,'FAILED_BREAK');
});
test('missing, stale and wrong-contract bars do not become trap verdicts',()=>{
 const drop=[...stable,bar(T-W,W,102,103,97,98)];
 assert.equal(exec(drop,[],100.5).status,'RECLAIM_UNVERIFIED');
 assert.equal(exec(drop.slice(0,-1),[],98).status,'UNAVAILABLE');
 assert.equal(exec([...stable,{...drop.at(-1),marketSymbol:'OTHERUSDT'}],[],98).status,'UNAVAILABLE');
});

test('rolling a broken floor into the next candle is not recovery; a new defended base is',()=>{
 const prior=Array.from({length:4},(_,i)=>bar(T-(7-i)*W,W,101,105,100,103));
 const drop=bar(T-3*W,W,102,103,94,95),a=bar(T-2*W,W,95,97,93,95),b=bar(T-W,W,94,96,93.5,95);
 assert.equal(exec([...prior,drop,a,b],[],95).defer,true);
 const recovered=bar(T-W,W,96,99,94,98);
 assert.equal(exec([...prior,drop,a,recovered],[],98.5).defer,false);
});

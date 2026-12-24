'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {inspectEntryTrap,createEntryTrap,MICRO,PENDING}=require('../cloud-worker/paper-entry-trap');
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
 assert.equal(exec(drop,[],100.5).defer,true);
 assert.equal(exec(drop,[],100.5).reason,PENDING);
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

const t1=now-1000;
const microBars=Array.from({length:16},(_,i)=>bar(t1-(16-i)*M,M,100,101,99,100));
const inspect=(guard,t,one,price,setup='E1',five=[])=>guard({symbol,now:t,price,entryTf:'5m',setup,stream:{closedWindow:(s,tf)=>tf==='1m'?one:five}});
test('micro drop needs both conditions and cannot be bypassed by switching molds',()=>{
 const g=createEntryTrap();
 assert.equal(inspect(g,now,microBars,99).defer,false);
 assert.equal(inspect(g,now,microBars,95).defer,false);
 assert.equal(inspect(g,now,microBars,94).reason,MICRO);
 assert.equal(inspect(g,now,microBars.slice(1),99.1,'E3').reason,MICRO);
 assert.equal(inspect(g,now,microBars,99.1,'E3').defer,true);
 assert.equal(inspect(g,now,[],undefined).reason,MICRO);
 const red=bar(t1,M,94,100,93,98);
 assert.equal(inspect(g,now+M,[...microBars,red],99.3).defer,true);
 const reclaim=bar(t1+M,M,98,100,97,99.5);
 assert.equal(inspect(g,now+2*M,[...microBars,red,reclaim],99.6).status,'RECLAIMED');
});
test('missing 1m without proven failure is not a new veto',()=>{
 assert.equal(inspect(createEntryTrap(),now,microBars.slice(1),94).defer,false);
 for(const bad of [{marketSymbol:'OTHERUSDT'},{marketObservedAtMs:now+1}])assert.equal(inspect(createEntryTrap(),now,[...microBars.slice(0,-1),{...microBars.at(-1),...bad}],94).defer,false);
});
test('new defended base or bounded expiry are distinct',()=>{
 const g=createEntryTrap();assert.equal(inspect(g,now,microBars,94).defer,true);
 const a=bar(t1,M,94,95,92,94),b=bar(t1+M,M,94,96,93,95.5),c=bar(t1+2*M,M,95.5,97,95,96.5);
 assert.equal(inspect(g,now+3*M,[...microBars,a,b,c],96.5).status,'NEW_DEFENDED_BASE');
 const h=createEntryTrap();assert.equal(inspect(h,now,microBars,94).defer,true);
 assert.equal(inspect(h,now+5*M+1,[],94).status,'EXPIRED_NOT_RECLAIMED');
});
test('recovered 5m floor does not bypass an unresolved micro failure',()=>{
 const g=createEntryTrap(), prior=stable.map(b=>({...b,low:90})), drop=bar(T-W,W,102,103,89,89.5);
 assert.equal(inspect(g,now,microBars,94,'E1',[...prior,drop]).reason,MICRO);
 assert.equal(inspect(g,now,microBars,99.1,'E2',[...prior,drop]).reason,MICRO);
});
test('first failed breakout timestamp is frozen; a new defended base can qualify BELOW old ceiling',()=>{
 const before=Array.from({length:4},(_,i)=>bar(T-(6-i)*W,W,101,105,100,103));
 const cross=bar(T-2*W,W,104,109,103,108), failed=bar(T-W,W,108,109,95,99);
 const bars=[bar(T,M,99,100,94,96),bar(T+M,M,96,98,95,97),bar(T+2*M,M,97,99,96,98),bar(T+3*M,M,98,101,97,100.5)];
 const g=createEntryTrap();
 const x=inspect(g,T+4*M+1000,bars,100,'E3',[...before,cross,failed]);
 assert.equal(x.status,'NEW_DEFENDED_BASE');assert.equal(x.recovery.defendedLow,94);assert.equal(x.recovery.level,100); // initial base high
 assert.equal(inspect(createEntryTrap(),T+4*M+1000,bars,98,'E3',[...before,cross,failed]).defer,true);
 assert.equal(inspect(createEntryTrap(),T+3*M+1000,bars.slice(0,-1),100,'E3',[...before,cross,failed]).defer,true);
});

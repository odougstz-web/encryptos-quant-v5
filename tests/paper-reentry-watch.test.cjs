const {test}=require('node:test');
const a=require('node:assert/strict');
const {openWatch,inspectWatch,gateAfterBe}=require('../cloud-worker/paper-reentry-watch');
const M=60000,S=1800000000000, symbol='SKYAIUSDT';
const pos={symbol,side:'LONG',source:'PAPER_CLOUD',surfPresetVersion:2,beLocked:true,
  legacyPaperReceipt:{x:1},entry:100,stop:100.15,initialStop:95};
const rec={id:'canonical',closedAt:S+15000,roePct:8};
const watch=openWatch(pos,rec,100.12,'STOP 0x0 / ESCADA');
const row=(i,[open,high,low,close],closed=true)=>({marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:'1m',marketOpenTimeMs:S+i*M,marketCloseTimeMs:S+(i+1)*M-1,marketObservedAtMs:closed?S+(i+1)*M:S+i*M+1,open,high,low,close});
const base={allowed:false,remainingSec:90};
test('only confirmed legacy Paper LONG protected stop arms a watch; partial profit qualifies',()=>{
 a.equal(watch.level,100.15);
 a.ok(!openWatch(pos,rec,99,'STOP LOSS'));
 a.ok(!openWatch(pos,rec,110,'ALVO SURF MÁXIMO'));
 a.ok(!openWatch({...pos,paperReentryFrom:'prev'},rec,100.12,'STOP 0x0 / ESCADA'));
 a.ok(!openWatch({...pos,source:'OTHER'},rec,100.12,'STOP 0x0 / ESCADA'));
});
test('full post-close reclaim then breakout with a fresh live hold; original gate remains for other cases',()=>{
 const b=[row(1,[100,100.5,99.8,100.3]),row(2,[100.3,101,100.22,100.8]),row(3,[100.8,100.8,100.8,100.8],false)];
 a.equal(inspectWatch(watch,symbol,b,sTime(2)).status,'WAIT_FRESH_BREAK');
 const ready=inspectWatch(watch,symbol,b,sTime(3));
 a.equal(ready.status,'READY');a.equal(ready.confirmedMs,S+3*M);
 a.equal(gateAfterBe(base,ready).allowed,true);
 a.equal(gateAfterBe(base,null),base);
 a.equal(inspectWatch(watch,symbol,[b[0],b[1],row(3,[100.2,100.2,100.2,100.2],false)],sTime(3)).status,'WAIT_LIVE_HOLD');
});
function sTime(i){return S+i*M+10}
test('recovery already above the level still needs a new defended range and close above it',()=>{
 const b=[row(1,[100.4,100.9,100.3,100.65]),row(2,[100.65,100.8,100.5,100.6]),row(3,[100.61,101.1,100.6,101]),row(4,[101,101,101,101],false)];
 const r=inspectWatch(watch,symbol,b,sTime(4));
 a.equal(r.status,'READY');a.equal(r.reclaimHigh,100.9);
});
test('a sweep below the original floor invalidates; no stale, Spot, missing or same-exit-minute shortcut',()=>{
 const b=[row(0,[100,102,99,101]),row(1,[100,100.5,94,100.3]),row(2,[100.3,101,100.22,100.8]),row(3,[100.8,100.8,100.8,100.8],false)];
 const r=inspectWatch(watch,symbol,b,sTime(3));
 a.equal(r.status,'STRUCTURE_LOST');a.equal(gateAfterBe({allowed:true},r).allowed,false);
 a.equal(inspectWatch(watch,symbol,[b[0],b[2],b[3]],sTime(3)).status,'WAIT_USDM_1M');
 a.equal(inspectWatch(watch,symbol,[b[0],{...b[1],marketSource:'BINANCE_SPOT'},b[2],b[3]],sTime(3)).status,'WAIT_USDM_1M');
 a.equal(inspectWatch(watch,symbol,b,sTime(34)),null);
});
test('a confirmed return under the prior breakout does not re-enter on a live tick alone',()=>{
 const retest=row(1,[100,100.5,99.8,100.3]);
 const breakout=row(2,[100.3,101,100.22,100.8]);
 const returned=row(3,[100.8,100.82,100.3,100.4]);
 const mark=row(4,[100.65,100.65,100.65,100.65],false);
 a.equal(inspectWatch(watch,symbol,[retest,breakout,returned,mark],sTime(4)).status,'WAIT_LIVE_HOLD');
 const recovered=row(4,[100.4,100.72,100.35,100.7]);
 const held=row(5,[100.7,100.7,100.7,100.7],false);
 const ready=inspectWatch(watch,symbol,[retest,breakout,returned,recovered,held],sTime(5));
 a.equal(ready.status,'READY');
 a.equal(ready.route,'RETESTE_RECUPERADO');
});

test('recovered official final minutes preserve the watch, but only a fresh WS mark can authorize readiness',()=>{
 const b=[row(1,[100,100.5,99.8,100.3]),row(2,[100.3,101,100.22,100.8]),row(3,[100.8,100.8,100.8,100.8],false)];
 b[0].marketTransport='BINANCE_USDM_PUBLIC_REST';
 b[1].marketTransport='BINANCE_USDM_RECORDER_WS';
 b[0].marketObservedAtMs=sTime(3)-5;
 b[1].marketObservedAtMs=sTime(3)-4;
 a.equal(inspectWatch(watch,symbol,b,sTime(3)).status,'READY');
 a.equal(inspectWatch(watch,symbol,b.slice(0,2),sTime(3)).status,'WAIT_LIVE_HOLD');
 a.equal(inspectWatch(watch,symbol,[...b.slice(0,2),{...b[2],marketTransport:'BINANCE_USDM_PUBLIC_REST'}],sTime(3)).status,'WAIT_LIVE_HOLD');
 a.equal(inspectWatch(watch,symbol,[{...b[0],marketObservedAtMs:sTime(3)+1},b[1],b[2]],sTime(3)).status,'WAIT_USDM_1M');
 a.equal(inspectWatch(watch,symbol,[{...b[0],low:94},b[1],b[2]],sTime(3)).status,'STRUCTURE_LOST');
});

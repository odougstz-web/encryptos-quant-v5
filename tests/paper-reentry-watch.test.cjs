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

test('canonical HOME Surf close provides 15m evidence, not a new reentry veto',()=>{
 const {surfExitEvidence,inspectSurfReentry}=require('../cloud-worker/paper-reentry-watch');
 const home='HOMEUSDT',opened=1797956122000,closed=1797967802000;
 const p={...pos,symbol:home,paperStructuralSurfVersion:2,paperSurfTrailVersion:2,openedSec:opened/1000,
   structuralSurf:{pivot:.00690,stop:.00689655,pivotAt:1797962400000,confirmedAt:1797965100000,appliedAt:1797965115655}};
 const record={id:'PAPER_65d3c3f566ca75a6',closedAt:closed};
 const ev=surfExitEvidence(p,record,.00689655,'STOP ESTRUTURAL SURF');
 a.equal(ev.floor,.00690);a.equal(ev.sourceTf,'15m');
 a.equal(openWatch(p,record,.00689655,'STOP ESTRUTURAL SURF'),null);
 a.equal(surfExitEvidence(p,record,.00689655,'STOP LOSS'),null);
 a.equal(surfExitEvidence({...p,structuralSurf:{...p.structuralSurf,appliedAt:closed+1}},record,.00689655,'STOP ESTRUTURAL SURF'),null);
 const tf=5*M,start=1797967800000;
 const b=(i,[open,high,low,close])=>({marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketSymbol:home,marketTf:'5m',
  marketOpenTimeMs:start+i*tf,marketCloseTimeMs:start+(i+1)*tf-1,marketObservedAtMs:start+(i+1)*tf,
  open,high,low,close});
 const real=[b(0,[.006947,.006983,.0068,.006968]),b(1,[.006968,.007048,.006863,.006887]),b(2,[.006887,.006944,.006851,.006898])];
 const now=start+3*tf+M+7000;
 const inspect=(bars,price=.006928,time=now)=>inspectSurfReentry(ev,{symbol:home,now:time,price,stream:{closedWindow:()=>bars}});
 a.equal(inspect(real).state,'NO_FRESH_STRUCTURE_5M');
 a.equal(inspect([...real,b(3,[.006898,.006955,.006787,.0068])]).state,'NO_FRESH_STRUCTURE_5M');
 a.equal(inspect([]).state,'WAIT_POST_EXIT_5M');
 a.equal(inspect(real,.006928,closed+61*M),null);
 const lower=[b(1,[.006968,.007048,.006863,.006887]),b(2,[.006887,.006894,.006840,.006874]),b(3,[.006874,.006900,.006847,.006897])];
 a.equal(inspect(lower,.006897,start+4*tf+100).state,'ACCEPTED_NEW_DEFENDED_BASE_5M');
 a.equal(inspect(lower,.006890,start+4*tf+100).state,'NO_FRESH_STRUCTURE_5M');
 a.equal(gateAfterBe(base,inspect(real)),base,'shadow must never override original cooldown');
});

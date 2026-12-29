const {test}=require('node:test');
const a=require('node:assert/strict');
const E=require('../js/strategy/unified-paper-engine');
const {exactExitTape,proposeTrail}=require('../cloud-worker/paper-structural-surf');
const symbol='SKYAIUSDT', base=1800000000000, f=900000;
const initial={source:'PAPER_CLOUD',symbol,side:'LONG',surfPresetVersion:2,paperStructuralSurfVersion:1,
 legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol},entry:100,initialStop:97,stop:97,
 liq1:103,liq2:105,target:109,qtyInitial:100,qtyOpen:100,remWeight:1,leverage:10,
 sizingSnapshot:{plannedQty:100,plannedMarginUsd:1000,plannedNotionalUsd:10000},marginUsd:1000,
 openedSec:base/1000-100,partialTakePct:25,beTriggerRoePct:12};
test('Paper Structural Surf keeps normal partials and original balance; old snapshots still close at the fixed target',()=>{
 const p1=E.transition(initial,103,null,{});
 a.equal(p1.position.qtyOpen,75);
 a.equal(p1.position.partialStage,1);
 const p2=E.transition(p1.position,105,null,{});
 a.equal(p2.position.qtyOpen,50);
 a.equal(p2.position.stop,103);
 const p3=E.transition(p2.position,109,null,{});
 a.equal(p3.position.targetTouched,true);
 a.equal(p3.position.qtyOpen,50);
 a.deepEqual(p3.events.map(e=>e.type),['SURF_REF']);
 a.equal(p3.close,null);
 a.equal(E.transition(p3.position,110,null,{}).events.length,0);
 a.equal(E.transition(p3.position,102,null,{}).close,'STOP ESTRUTURAL SURF');
 a.equal(E.transition({...p2.position,paperStructuralSurfVersion:undefined},109,null,{}).close,'ALVO SURF MÁXIMO');
});
test('the pre-partial 0x0 and structural loss are unchanged',()=>{
 const p1=E.transition(initial,102,null,{});
 a.equal(p1.position.beLocked,true);
 a.equal(E.transition(p1.position,100,null,{}).close,'STOP 0x0 / ESCADA');
 a.equal(E.transition(initial,96,null,{}).close,'STOP LOSS');
});
function row(tf,o,low, closed=true) {
 const len=tf==='15m'?f:60000;
 return {time:o/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:tf,
   marketOpenTimeMs:o,marketCloseTimeMs:o+len-1,marketObservedAtMs:closed?o+len:o+1,
   open:low+1,high:low+3,low,close:low+2};
}
test('stop rises only after two closed right-hand candles and verified Liq1/Liq2 quantities',()=>{
 const turn=[111,109,106,108,110].map((low,i)=>row('15m',base+i*f,low));
 const w={...initial,stop:103,qtyOpen:50,partialStage:2,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base+f}]};
 const now=base+5*f, book={ok:true,symbol,ts:now-10,refPrice:112,
   topBidWalls:[{side:'BID',price:105.8,usd:400000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}],
   topAskWalls:[{side:'ASK',price:115,usd:400000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}]};
 a.equal(proposeTrail(w,turn,book,112,now-1),null);
 const r=proposeTrail(w,turn,book,112,now);
 a.deepEqual([r.pivot,r.support,r.resistance,r.mode],[106,105.8,115,'FUNDO_E_LIQUIDEZ_USDM']);
 a.ok(103<r.stop&&r.stop<105.8);
 a.equal(proposeTrail({...w,stop:107},turn,book,112,now),null);
 a.equal(proposeTrail({...w,partials:w.partials.slice(0,1)},turn,book,112,now),null);
 const mixed={...book,topBidWalls:[{...book.topBidWalls[0],exchanges:['BINANCE_SPOT','BINANCE_PERP']}]};
 a.equal(proposeTrail(w,turn,mixed,112,now).mode,'FUNDO_15M');
});
test('no Spot mark and no future or gapped historical bar are accepted as exit evidence',()=>{
 const now=base+2*60000+100;
 const old=row('1m',base,101), latest=row('1m',base+60000,102), live=row('1m',base+2*60000,102,false);
 a.deepEqual(exactExitTape([old,latest,live],symbol,now),{closed:[old,latest],live});
 a.deepEqual(exactExitTape([old,{...live,marketSource:'BINANCE_SPOT'}],symbol,now),{closed:[],live:null});
 a.deepEqual(exactExitTape([old,latest,{...live,marketObservedAtMs:now+1}],symbol,now),{closed:[old,latest],live:null});
});

test('a moving book target is renewed in place; touching it is not an exit',()=>{
 const {advanceLiquiditySurf}=require('../cloud-worker/paper-structural-surf');
 const w={...initial,stop:103,partialStage:2,qtyOpen:50,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base}]};
 const book=(px,wall,ts)=>({ok:true,symbol,ts,refPrice:px,
   topAskWalls:[{side:'ASK',price:wall,usd:400000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}]});
 const quote=(price,ts)=>({close:price,marketObservedAtMs:ts});
 const first=advanceLiquiditySurf(w,[],book(111,114,base),quote(111,base),base);
 a.equal(first.target.price,114);
 const drift=advanceLiquiditySurf({...w,paperLiquiditySurf:first},[],book(111,117,base+20000),quote(111,base+20000),base+20000);
 a.equal(drift.target.price,117);a.equal(drift.visited,null);
 const reached=advanceLiquiditySurf({...w,paperLiquiditySurf:drift},[],book(117,120,base+30000),quote(117,base+30000),base+30000);
 a.equal(reached.target.price,120);a.equal(reached.visited.price,117);a.equal(reached.rejection,null);
 const prior=row('15m',base+f,112), next=row('15m',base+2*f,108);
 const closed=advanceLiquiditySurf({...w,paperLiquiditySurf:reached},[prior,next],null,quote(110,base+3*f),base+3*f);
 a.equal(closed.rejection.level,117);a.equal(closed.rejection.broken,112);
 const recovered=advanceLiquiditySurf({...w,paperLiquiditySurf:reached},[prior,next],null,quote(113,base+3*f),base+3*f);
 a.equal(recovered.rejection,null);
 const late=advanceLiquiditySurf({...w,paperLiquiditySurf:drift},[],null,quote(117,base+130000),base+130000);
 a.equal(late.visited,null);
});

test('the short magnet rolls independently of the actual order book; model alone cannot trigger a close',()=>{
 const {advanceLiquiditySurf}=require('../cloud-worker/paper-structural-surf');
 const w={...initial,stop:103,partialStage:2,qtyOpen:50,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base}]};
 const model=(now,ref,price)=>({symbol,leveragePools:{isEstimated:true,model:'OHLCV_OI_LSR_FUNDING_LIQUIDATION_POOLS_V1',
   generatedAt:now,referencePrice:ref,shortPoolsAbove:[{side:'SHORT_LIQ',isVirgin:true,price,usd:40000}]}});
 const x=advanceLiquiditySurf(w,[],model(base,111,115),{close:111,marketObservedAtMs:base},base);
 a.equal(x.target.price,115);a.equal(x.target.source,'SHORTS_ESTIMADOS');a.equal(x.bookTarget,null);
 const y=advanceLiquiditySurf({...w,paperLiquiditySurf:x},[],model(base+30000,115.5,119),{close:115.5,marketObservedAtMs:base+30000},base+30000);
 a.equal(y.target.price,119);a.equal(y.visited,null);a.equal(y.rejection,null);
 a.equal(advanceLiquiditySurf(w,[],model(base,111,115),{close:111,marketObservedAtMs:base+301000},base+301000).target,null);
});

test('lower estimated pocket is shown, can cushion a confirmed pivot, and cannot widen a stop',()=>{
 const {advanceLiquiditySurf}=require('../cloud-worker/paper-structural-surf');
 const turn=[111,109,106,108,110].map((low,i)=>row('15m',base+i*f,low)),now=base+5*f;
 const w={...initial,stop:103,qtyOpen:50,partialStage:2,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base+f}]};
 const pool={symbol,leveragePools:{isEstimated:true,model:'OHLCV_OI_LSR_FUNDING_LIQUIDATION_POOLS_V1',
   generatedAt:now,referencePrice:112,
   shortPoolsAbove:[{side:'SHORT_LIQ',isVirgin:true,price:116,usd:8000}],
   longPoolsBelow:[{side:'LONG_LIQ',isVirgin:true,price:109.5,usd:18000},{side:'LONG_LIQ',isVirgin:true,price:105.7,usd:40000}]}};
 const t=advanceLiquiditySurf(w,turn,pool,{close:112,marketObservedAtMs:now},now);
 a.equal(t.target.price,116);a.equal(t.lowerTarget.price,109.5);
 a.equal(t.lowerTarget.source,'LONGS_ESTIMADOS');a.equal(t.rejection,null);
 const p=proposeTrail(w,turn,pool,112,now);
 a.equal(p.lowerPool,105.7);a.ok(p.stop<105.7&&p.stop>103);
 a.equal(proposeTrail({...w,stop:105.8},turn,pool,112,now),null);
});

test('structural trail receives final 15m closes assembled from three exact 5m closes, not the current candle',()=>{
 const {closedSurfStructure}=require('../cloud-worker/paper-structural-surf');
 const step=f/3, at=base+5*f;
 const five=[111,109,106,108,110].flatMap((low,j)=>[0,1,2].map(i=>{
   const o=base+j*f+i*step;
   return {...row('1m',o,low+i*.1),marketTf:'5m',marketCloseTimeMs:o+step-1,marketObservedAtMs:o+step};
 }));
 const closed=closedSurfStructure([],five,symbol,at);
 a.equal(closed.length,5);
 a.equal(closed[2].low,106);
 a.equal(closed[2].marketTransport,'BINANCE_USDM_FINAL_5M_AGGREGATE');
 const w={...initial,stop:103,qtyOpen:50,partialStage:2,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base+f}]};
 a.equal(proposeTrail(w,closed,null,112,at).pivot,106);
 for(const extra of [five.slice(0,-1),[...five.slice(0,-1),{...five.at(-1),marketObservedAtMs:at+1}],
   [...five.slice(0,-1),{...five.at(-1),marketSource:'BINANCE_SPOT'}]]){
   a.equal(proposeTrail(w,closedSurfStructure([],extra,symbol,at),null,112,at),null);
 }
 const native=row('15m',base+2*f,105);
 a.equal(closedSurfStructure([native],five,symbol,at)[2],native);
});

test('Surf reads real stream closes on both sides of a native gap before enforcing continuity',()=>{
 const {createPaperUsdmStream}=require('../cloud-worker/paper-usdm-stream');
 const {readSurfStructure}=require('../cloud-worker/paper-structural-surf');
 const end=base+5*f, step=f/3;
 let now=base, receive;
 const stream=createPaperUsdmStream({now:()=>now,makeSocket:()=>({
   readyState:1,send(){},close(){},addEventListener(name,cb){if(name==='message')receive=cb;}
 })});
 stream.updateSymbols([symbol,'RIVERUSDT']);
 const emit=(tf,t,low,closed=true,s=symbol)=>{
   const T=t+(tf==='15m'?f:step)-1;
   const E=closed?T+1:T-1000;
   now=E+500;
   const data={e:'kline',s,E,k:{s,i:tf,t,T,x:closed,o:low+1,h:low+3,l:low,c:low+2,q:300,Q:150,n:43,v:250}};
   receive({data:JSON.stringify({stream:s.toLowerCase()+'@kline_'+tf,data})});
 };
 [107,106,105,107].forEach((low,i)=>emit('15m',base+i*f,low));
 now=end+500;
 const w={...initial,stop:103,qtyOpen:50,partialStage:2,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base}]};
 a.deepEqual(stream.closedWindow(symbol,'15m',48,now),[]);
 a.equal(stream.availableClosedBars(symbol,'15m',3,now).length,2); // cap is slots, not matches
 emit('5m',base+4*f,108);
 emit('5m',base+4*f+step,109);
 emit('5m',end-step,110,false);
 emit('5m',end-step,110,true,'RIVERUSDT');
 a.equal(proposeTrail(w,readSurfStructure(stream,symbol,now),null,111,now),null);
 emit('5m',end-step,110);
 const rows=readSurfStructure(stream,symbol,now);
 a.equal(rows.length,5);
 a.equal(rows.at(-1).marketTransport,'BINANCE_USDM_FINAL_5M_AGGREGATE');
 const trail=proposeTrail(w,rows,null,111,now);
 a.equal(trail.stop,104.9475);
 a.equal(trail.confirmedAt,end);
 a.equal(trail.appliedAt,now);
 a.equal(proposeTrail(w,rows,null,104,now),null);
 a.equal(stream.closedWindow(symbol,'15m',48,now).length,5);
 a.equal(stream.availableClosedBars(symbol,'15m',48,now).length,4);
 a.equal(stream.closedWindow(symbol,'5m',64,now).length,3);
 emit('15m',base+4*f,108.5);
 a.equal(readSurfStructure(stream,symbol,now).at(-1).low,108.5);
 now+=f;
 a.equal(proposeTrail(w,readSurfStructure(stream,symbol,now),null,111,now),null);
 stream.close();
});

test('structural exit sees a verified 1m stop bar between live packets, not invented marks or gapped history',()=>{
 const {createPaperUsdmStream}=require('../cloud-worker/paper-usdm-stream');
 const {readStructuralExitTape}=require('../cloud-worker/paper-structural-surf');
 let now=base+100, receive;
 const s=createPaperUsdmStream({now:()=>now,makeSocket:()=>({
   readyState:1,send(){},close(){},addEventListener(n,f){if(n==='message')receive=f;}
 })});
 s.updateSymbols([symbol]);
 const emit=(t,closed)=>{
   const T=t+59999,E=closed?T+2:t+100;
   now=E+20;
   receive({data:JSON.stringify({stream:symbol.toLowerCase()+'@kline_1m',
     data:{e:'kline',s:symbol,E,k:{s:symbol,i:'1m',t,T,x:closed,o:104,h:105,l:102,c:104,v:100,q:400,Q:200,n:12}}})});
 };
 emit(base,true);
 a.deepEqual(exactExitTape(s.window(symbol,'1m',65,now),symbol,now),{closed:[],live:null});
 const tape=readStructuralExitTape(s,symbol,now);
 a.equal(tape.live,null);
 a.equal(tape.closed[0].low,102);
 const p={...initial,stop:103,beLocked:true,stopProtectsProfit:true};
 a.ok(E.transition(p,Math.min(p.stop,tape.closed[0].open),null,{}).close);
 const wrongMarket={...tape.closed[0],marketSymbol:'TRUSTUSDT'};
 a.equal(readStructuralExitTape(null,symbol,now,[wrongMarket]).closed.length,0);
 emit(base+2*60000,false);
 const gapped=readStructuralExitTape(s,symbol,now);
 a.equal(gapped.closed.length,0);
 a.equal(gapped.live.marketOpenTimeMs,base+2*60000);
});

test('v2 replay SKYAI: actual Liq1 cannot relax an earlier BE to survive the later wick; initial stop is never widened',()=>{
 const x={...initial,paperStructuralSurfVersion:2,entry:.05528,initialStop:.0533452,stop:.0533452,
 liq1:.05865208,liq2:.061997626,target:.07};
 const early=E.transition(x,.0562,null,{}).position;
 a.ok(early.beLocked&&early.stop>x.entry);
 const fill=E.transition(early,x.liq1,null,{}).position;
 a.equal(fill.partialStage,1);a.equal(fill.qtyOpen,75);
 a.equal(fill.stop,early.stop);
 const cost=require('../js/strategy/paper-execution');
 a.ok(fill.realizedUsd+cost.leg('LONG',x.entry,fill.stop,fill.qtyOpen).netUsd>=-1e-7);
 a.equal(E.transition(fill,.05492,null,{}).close,'STOP 0x0 / ESCADA');
 const deferred=E.transition({...x,beTriggerRoePct:0},x.liq1,null,{}).position;
 a.ok(deferred.stop>=x.initialStop&&deferred.stop<.05492);
 a.ok(deferred.realizedUsd+cost.leg('LONG',x.entry,deferred.stop,deferred.qtyOpen).netUsd>=-1e-7);
 a.equal(E.transition({...fill,paperStructuralSurfVersion:1,stop:early.stop},.05492,null,{}).close,'STOP 0x0 / ESCADA');
 const p2=E.transition(fill,.06217,null,{}).position;
 a.equal(p2.partialStage,2);a.equal(p2.qtyOpen,50);a.equal(p2.stop,fill.stop);
 // An existing independent tightened stop cannot be lowered.
 const guarded=E.transition({...early,stop:.056},x.liq1,null,{}).position;
 a.equal(guarded.stop,.056);
 a.equal(E.transition(x,.0533,null,{}).close,'STOP LOSS');
 // Without a real partial, keep the original pre-partial protection.
 a.equal(E.transition(early,.05528,null,{}).close,'STOP 0x0 / ESCADA');
});
test('v2 trailing starts after verified first partial; no premature or synthetic protection',()=>{
 const {proposeTrail}=require('../cloud-worker/paper-structural-surf');
 const turn=[111,109,106,108,110].map((low,i)=>row('15m',base+i*f,low));
 const w={...initial,paperStructuralSurfVersion:2,stop:99,qtyOpen:75,partialStage:1,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base+f}]};
 a.ok(proposeTrail(w,turn,null,112,base+5*f).stop>99);
 a.equal(proposeTrail({...w,qtyOpen:74},turn,null,112,base+5*f),null);
 a.equal(proposeTrail(w,turn,null,112,base+5*f-1),null);
});
test('v2 partial target follows a fresh, actually crossed book wall; estimates and stale walls cannot fill',()=>{
 const {advanceLiquiditySurf,readNativeSurfContext}=require('../cloud-worker/paper-structural-surf');
 const w={...initial,paperStructuralSurfVersion:2,stop:99,qtyOpen:75,partialStage:1,beLocked:true,
   partials:[{type:'LIQ1',qty:25,at:base-1000}]};
 const book=(ts,px,wall)=>({ok:true,symbol,ts,refPrice:px,bookFeed:'USD_M_DEPTH20_WS',
   topAskWalls:[{side:'ASK',price:wall,usd:400000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}]});
 const quote=(price,ts)=>({close:price,marketObservedAtMs:ts});
 const start=advanceLiquiditySurf(w,[],book(base,103.5,104),quote(103.5,base),base);
 const next=advanceLiquiditySurf({...w,paperLiquiditySurf:start},[],null,quote(104.2,base+1000),base+1000);
 a.equal(next.partial2.price,104);
 a.equal(advanceLiquiditySurf({...w,paperLiquiditySurf:start},[],null,quote(104.2,base+9000),base+9000).partial2,null);
 a.equal(advanceLiquiditySurf({...w,paperLiquiditySurf:{target:{price:104,source:'SHORTS_ESTIMADOS',seenAt:base}}},[],null,quote(104.2,base+1000),base+1000).partial2,null);
 const native=readNativeSurfContext({'ema_trend:1m':0,'ema_trend:5m':-2,'ema_trend:1h':6,'exp_btc:5m':3},base);
 a.deepEqual(native.ema,{'1m':0,'5m':-2,'15m':null,'1D':null});
 a.equal(native.oi5,null);a.equal(native.btc5,3);
});
test('v2 macro context uses only continuous finalized USD-M pivots, never a forming higher-timeframe candle',()=>{
 const {readMacroSurf}=require('../cloud-worker/paper-structural-surf');
 const h=3600000, start=Math.ceil(base/h)*h, now=start+5*h;
 const rows=[105,107,110,106,105].map((high,i)=>{const t=start+i*h;return {...row('1m',t,90),
 marketTf:'1h',marketCloseTimeMs:t+h-1,marketObservedAtMs:t+h,high};});
 const stream={closedWindow:(s,tf)=>tf==='1h'?rows:[]};
 const out=readMacroSurf(stream,symbol,102,now,{asOfMs:now-1,ema:{'1D':3}});
 a.equal(out.references[0].price,110);a.equal(out.references[0].source,'TOPO_1H_ESTIMADO');
 a.equal(out.eassets.ema['1D'],3);
 a.equal(readMacroSurf(stream,symbol,102,now-1,{asOfMs:now}).references.length,0);
 a.equal(readMacroSurf(stream,symbol,102,now,{asOfMs:now-120001}).eassets,null);
});

test('historical losing controls RIVER and USELESS 20/12: no partial, no changed initial stop',()=>{
 for(const [symbol,entry,stop,liq1,liq2,high,exit] of [
 ['RIVERUSDT',1.3023,1.2918816,1.3219647,1.3384727,1.3069,1.2886],
 ['USELESSUSDT',.11713,.11595667,.11930036,.12120381,.11728,.11581]]){
   const w={...initial,symbol,legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol},
     paperStructuralSurfVersion:2,entry,initialStop:stop,stop,liq1,liq2,target:liq2*1.1};
   const peak=E.transition(w,high,null,{}).position;
   a.equal(peak.partialStage,0);a.equal(peak.stop,stop);
   a.equal(E.transition(peak,exit,null,{}).close,'STOP LOSS');
 }
});

test('new Surf trail ratchets on a defended rising 15m pullback only after a closed reclaim',()=>{
 const bars=[
   [0.05336,0.06141,0.05229,0.06137],
   [0.06134,0.06217,0.05492,0.06107],
   [0.06105,0.06358,0.05850,0.06209],
   [0.06208,0.06677,0.05970,0.06101],
   [0.06103,0.06852,0.06036,0.06705],
   [0.06707,0.06843,0.06552,0.06736],
   [0.06733,0.06970,0.06475,0.06918],
   [0.06918,0.07462,0.06822,0.07361]
 ].map(([open,high,low,close],i)=>({...row('15m',base+i*f,low),open,high,low,close}));
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:2,
   entry:.05528,initialStop:.0533452,stop:.054266616316,liq1:.05865208,liq2:.061997626,
   qtyOpen:75,partialStage:1,beLocked:true,partials:[{type:'LIQ1',qty:25,at:base+200000}]};
 a.equal(proposeTrail(w,bars,null,.06101,base+4*f),null);
 a.equal(proposeTrail(w,bars,null,.06705,base+5*f-1),null);
 const first=proposeTrail(w,bars,null,.06705,base+5*f);
 a.equal(first.confirmation,'RECLAIM'); a.equal(first.pivot,.05970);
 a.ok(first.stop>.0596&&first.stop<.0597);
 a.equal(proposeTrail({...w,paperSurfTrailVersion:undefined},bars,null,.06705,base+5*f),null);
 const moved={...w,stop:first.stop,structuralSurf:first};
 a.equal(proposeTrail(moved,bars,null,.06918,base+7*f),null);
 const second=proposeTrail(moved,bars,null,.07361,base+8*f);
 a.equal(second.pivot,.06475); a.ok(second.stop>.0647&&second.stop<.06475);
 a.equal(proposeTrail({...moved,stop:.065},bars,null,.07361,base+8*f),null);
});

test('new Surf reclaim ignores a wick above resistance, a lower retest, and an unfilled partial',()=>{
 const bars=[[100,109,99,108],[108,110,104,106],[106,111,105,109],[109,113,106,112]]
   .map(([open,high,low,close],i)=>({...row('15m',base+i*f,low),open,high,low,close}));
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:2,stop:100,qtyOpen:75,
   partialStage:1,beLocked:true,partials:[{type:'LIQ1',qty:25,at:base+1000}]};
 a.equal(proposeTrail(w,bars,null,109,base+3*f),null);
 a.equal(proposeTrail(w,bars,null,112,base+4*f).pivot,104);
 a.equal(proposeTrail(w,[...bars.slice(0,2),{...bars[2],low:103},bars[3]],null,112,base+4*f).pivot,103);
 a.equal(proposeTrail({...w,structuralSurf:{pivot:104,confirmedAt:base+2*f}},[...bars.slice(0,2),{...bars[2],low:103},bars[3]],null,112,base+4*f),null);
 a.equal(proposeTrail({...w,partials:[]},bars,null,112,base+4*f),null);
 a.equal(proposeTrail(w,bars.slice(0,2).concat(bars[3]),null,112,base+4*f),null);
});

test('1h trailing uses only completed native or four exact aligned 15m bars, preserving v2 plans',()=>{
 const {closedMacroSurfStructure}=require('../cloud-worker/paper-structural-surf');
 const hour=4*f, start=base-Math.floor(base%hour), now=start+5*hour;
 const hbars=[111,109,106,108,110].map((low,i)=>({...row('15m',start+i*hour,low),marketTf:'1h',marketCloseTimeMs:start+(i+1)*hour-1,marketObservedAtMs:start+(i+1)*hour}));
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,stop:100,qtyOpen:75,partialStage:1,
   beLocked:true,partials:[{type:'LIQ1',qty:25,at:start-1000}]};
 a.equal(proposeTrail({...w,paperSurfTrailVersion:2},[],null,112,now,hbars),null);
 a.equal(proposeTrail(w,[],null,112,now-1,hbars),null);
 const tr=proposeTrail(w,[],null,112,now,hbars);
 a.equal(tr.tf,'1h');a.equal(tr.pivot,106);a.equal(tr.mode,'FUNDO_1H');a.ok(tr.stop>100&&tr.stop<106);
 a.equal(proposeTrail({...w,stop:107},[],null,112,now,hbars),null);
 a.equal(proposeTrail({...w,partials:[]},[],null,112,now,hbars),null);
 a.equal(proposeTrail(w,[],null,112,now,hbars.filter((_,i)=>i!==3)),null);
 const quarter=[111,109,106,108].map((low,i)=>row('15m',start+i*f,low));
 const aggregated=closedMacroSurfStructure([],quarter,symbol,start+hour);
 a.equal(aggregated.length,1);a.equal(aggregated[0].low,106);a.equal(aggregated[0].marketObservedAtMs,start+hour);
 a.equal(aggregated[0].marketTransport,'BINANCE_USDM_FINAL_15M_AGGREGATE');
 a.equal(closedMacroSurfStructure([],quarter.slice(1),symbol,start+hour).length,0);
 a.equal(closedMacroSurfStructure([],quarter,symbol,start+hour-1).length,0);
 a.equal(closedMacroSurfStructure([],quarter.map((b,i)=>i===1?{...b,marketSymbol:'OTHERUSDT'}:b),symbol,start+hour).length,0);
 a.equal(closedMacroSurfStructure([hbars[0]],quarter,symbol,start+hour)[0].marketTransport,'BINANCE_USDM_PUBLIC_WS');
});

test('v3 only rebases the exact mechanical BE after a verified positive partial to protect whole-trade net zero',()=>{
 const cost=require('../js/strategy/paper-execution');
 const x={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,entry:.05528,initialStop:.0533452,stop:.0533452,
   liq1:.05865208,liq2:.061997626,target:.07,beTriggerRoePct:35};
 const early=E.transition(x,.0573,null,{}).position;
 a.ok(early.beLocked&&early.stop>x.entry);
 const fill=E.transition(early,x.liq1,null,{}).position;
 a.equal(fill.partialStage,1);a.ok(fill.paperNetProtection.rebasedMechanicalBe);
 a.ok(fill.stop>=x.initialStop&&fill.stop<.05492);
 a.ok(fill.realizedUsd+cost.leg('LONG',x.entry,fill.stop,fill.qtyOpen).netUsd>=-1e-7);
 a.equal(E.transition(fill,.05492,null,{}).close,null);
 a.equal(E.transition({...early,resetTightened:true},x.liq1,null,{}).position.stop,early.stop);
 a.equal(E.transition({...early,vacuumWarned:true},x.liq1,null,{}).position.stop,early.stop);
 a.equal(E.transition({...early,stop:.056},x.liq1,null,{}).position.stop,.056);
 a.equal(E.transition({...early,paperSurfTrailVersion:2},x.liq1,null,{}).position.stop,early.stop);
 a.equal(E.transition(early,.05528,null,{}).close,'STOP 0x0 / ESCADA');
});

test('adaptive 15m stair is new-position only, requires real partial and preserves strong or unavailable 1h',()=>{
 const {proposeAdaptiveStair}=require('../cloud-worker/paper-structural-surf');
 const now=base+4*f;
 const qs=[100,102,104,108].map((low,i)=>({...row('15m',base+i*f,low),
   open:low+.2,high:low+1,close:low+.8}));
 const hourRow=(low,i)=>{const t=now-(i+1)*3600000;return {time:t/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketSymbol:symbol,marketTf:'1h',
   marketOpenTimeMs:t,marketCloseTimeMs:t+3600000-1,marketObservedAtMs:t+3600000,open:low+1,low,high:low+3,close:low+2};};
 const strong=[97,95,92].map(hourRow).reverse();
 const weak=[96,98,92].map(hourRow).reverse();
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperSurfAdaptiveVersion:1,
   stop:100,qtyOpen:75,partialStage:1,beLocked:true,partials:[{type:'LIQ1',qty:25,at:base-10}]};
 a.equal(proposeAdaptiveStair(w,qs,null,109,now,strong),null,'hourly expansion protects even the first partial');
 a.equal(proposeAdaptiveStair(w,qs,null,109,now,[]),null,'missing macro is not weakness');
 a.equal(proposeAdaptiveStair({...w,paperSurfAdaptiveVersion:undefined},qs,null,109,now,weak),null);
 a.equal(proposeAdaptiveStair({...w,partialStage:0,partials:[]},qs,null,109,now,weak),null);
 const next=proposeAdaptiveStair(w,qs,null,109,now,weak);
 a.ok(next);a.equal(next.mode,'ESCADA_15M_ADAPTATIVA');a.equal(next.pivot,104);a.equal(next.stop,103.948);
 a.equal(next.confirmedAt,now);a.equal(next.appliedAt,now);
 a.equal(proposeAdaptiveStair({...w,stop:105},qs,null,109,now,weak),null,'never loosens a prior stop');
 a.equal(proposeAdaptiveStair({...w,structuralSurf:{confirmedAt:now}},qs,null,109,now,weak),null,'no repeated proof');
 a.equal(proposeAdaptiveStair(w,qs,null,109,now-1,weak),null,'no future close');
 const second={...w,partialStage:2,qtyOpen:50,partials:[...w.partials,{type:'LIQ2',qty:25,at:base+f}]};
 a.equal(proposeAdaptiveStair(second,qs,null,109,now,strong),null);
 a.equal(proposeAdaptiveStair(second,qs,null,109,now,weak).stop,next.stop);
 a.equal(proposeAdaptiveStair(w,qs,null,109,now,weak.map(x=>({...x,marketSymbol:'OTHERUSDT'}))),null);
 const book={ok:true,symbol,ts:now,refPrice:109,topBidWalls:[{side:'BID',price:103.8,usd:100000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}]};
 a.equal(proposeAdaptiveStair(w,qs,book,109,now,weak).stop,103.7481,'real nearby liquidity only lowers the proposed anchor, never current stop');
});

test('paid macro runner does not ratchet local structure during confirmed expansion, never reduces stop',()=>{
 const {selectMacroRunner}=require('../cloud-worker/paper-structural-surf');
 const now=base+4*3600000,px=125;
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,
   stop:103,qtyOpen:50,partialStage:2,beLocked:true,realizedUsd:20,paperNetProtection:{source:'LIQ1_LEDGER_NET',price:102,realizedUsd:10},
   partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base+f}]};
 const h={count:12,at:Math.floor(now/3600000)*3600000,close:120,event:'RANGE',expanding:true};
 const four={...h,at:Math.floor(now/14400000)*14400000};
 const wave={symbol,now,tf:'4h',state:'SUSTAINED',frames:{'1h':h,'4h':four}};
 const local={stop:118,tf:'15m'},macro={stop:112,tf:'1h'};
 a.equal(selectMacroRunner(w,local,macro,wave,px,now).trail,macro);
 a.equal(selectMacroRunner(w,local,null,wave,px,now).trail,null);
 a.equal(selectMacroRunner({...w,stop:115},local,macro,wave,px,now).trail,null);
 for(const bad of [{...wave,now:now-1},{...wave,state:'UNAVAILABLE'},{...wave,frames:{'1h':h,'4h':{...four,event:'FALSE_BREAK'}}},{...wave,frames:{'1h':{...h,event:'INVALIDATION'},'4h':four}}])
   a.equal(selectMacroRunner(w,local,macro,bad,px,now).trail,local);
 for(const bad of [{...w,paperMacroRunnerVersion:undefined},{...w,paperMacroRunnerPaper:false},{...w,paperNetProtection:null},{...w,realizedUsd:-1},{...w,stop:101}])
   a.equal(selectMacroRunner(bad,local,macro,wave,px,now).trail,local);
 a.equal(selectMacroRunner(w,local,macro,wave,px,now,true).trail,local);
});
test('paid runner recognizes 1h reclaim of the exact failed 4h ceiling without relaxing existing stops',()=>{
 const {selectMacroRunner}=require('../cloud-worker/paper-structural-surf');
 const now=Math.floor(base/(4*3600000))*4*3600000+3*3600000+300000;
 const hourlyEnd=Math.floor(now/3600000)*3600000,failedAt=Math.floor(now/14400000)*14400000;
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,
   paperMacroRecoveryRunnerVersion:1,paperMacroRecoveryRunnerPaper:true,stop:101,qtyOpen:50,partialStage:2,beLocked:true,
   realizedUsd:20,paperNetProtection:{source:'LIQ1_LEDGER_NET',price:100.5,realizedUsd:10},
   partials:[{type:'LIQ1',qty:25,at:initial.openedSec*1000+1000},{type:'LIQ2',qty:25,at:initial.openedSec*1000+2000}]};
 // Choose an opening timestamp that predates both partials and this checkpoint.
 w.openedSec=Math.floor((failedAt-3*3600000)/1000);w.partials=[{type:'LIQ1',qty:25,at:(w.openedSec+1)*1000},{type:'LIQ2',qty:25,at:(w.openedSec+2)*1000}];
 const hrows=[[100,104,99,102],[102,107,98,106],[106,111,105,110]].map(([open,high,low,close],i)=>{
  const t=hourlyEnd-(3-i)*3600000;return {time:t/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:'1h',marketOpenTimeMs:t,marketCloseTimeMs:t+3600000-1,marketObservedAtMs:t+3600000,open,high,low,close};
 });
 const h={count:48,at:hourlyEnd,close:110,event:'DEFENDED_RETEST',expanding:true};
 const four={count:48,at:failedAt,close:102,event:'FALSE_BREAK',expanding:true,high:104.5};
 const wave={symbol,now,tf:'4h',state:'SUSTAINED',frames:{'1h':h,'4h':four}};
 const local={stop:108,tf:'15m',mode:'ESCADA_15M_ADAPTATIVA'},macro={stop:103,tf:'1h'};
 const act=(ww=w,wwave=wave,px=110,hour=hrows,gap=false,mt=null)=>selectMacroRunner(ww,local,mt,wwave,px,now,gap,hour);
 a.equal(act().trail,null);a.equal(act().runner.reason,'PAID_1H_RECOVERED_4H_RANGE');
 a.equal(act(w,{...wave,state:'EXHAUSTION'}).trail,null,'micro exhaustion is not proof of failed hourly recovery');
 a.equal(act(w,wave,110,hrows,false,macro).trail,macro,'can promote a higher-clock stop');
 a.equal(act({...w,stop:104},wave,110,hrows,false,macro).trail,null,'never loosen existing stop');
 a.equal(act({...w,paperMacroRecoveryRunnerVersion:undefined}).trail,local,'existing position plans stay intact');
 a.equal(act({...w,paperMacroRecoveryRunnerPaper:false}).trail,local);
 a.equal(act({...w,paperNetProtection:null}).trail,local);
 a.equal(act(w,{...wave,frames:{'1h':{...h,event:'INVALIDATION'},'4h':four}}).trail,local);
 a.equal(act(w,wave,104,hrows).trail,local,'loss of recovered ceiling releases original protection');
 a.equal(act(w,wave,110,hrows.slice(1)).trail,local,'do not invent missing hourly evidence');
 a.equal(act(w,wave,110,hrows,true).trail,local,'gaps preserve existing protection');
});
test('two paid partials and two post-fill hourly advances isolate local exhaustion from 4h failure',()=>{
 const {selectMacroRunner}=require('../cloud-worker/paper-structural-surf');
 const now=Math.floor(base/14400000)*14400000+3*3600000+300000,end=Math.floor(now/3600000)*3600000;
 const w={...initial,openedSec:(end-5*3600000)/1000,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,
 paperMacroLocalExhaustionVersion:1,paperMacroLocalExhaustionPaper:true,stop:101,qtyOpen:50,partialStage:2,beLocked:true,
 realizedUsd:20,paperNetProtection:{source:'LIQ1_LEDGER_NET',price:100.5,realizedUsd:10},
 partials:[{type:'LIQ1',qty:25,at:end-4*3600000},{type:'LIQ2',qty:25,at:end-3*3600000}]};
 const hour=[[102,105,101,104],[104,109,103,108],[108,113,107,112]].map(([open,high,low,close],i)=>{
 const t=end-(3-i)*3600000;return {time:t/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:'1h',marketOpenTimeMs:t,marketCloseTimeMs:t+3600000-1,marketObservedAtMs:t+3600000,open,high,low,close};});
 const h={count:48,at:end,close:112,event:'BREAK_PENDING',expanding:true},four={count:48,at:Math.floor(now/14400000)*14400000,close:110,event:'ACCEPTED',expanding:true};
 const wave={symbol,now,tf:'4h',state:'EXHAUSTION',frames:{'1h':h,'4h':four}};
 const local={stop:110,tf:'15m'},macro={stop:105,tf:'1h'};
 const call=(p=w,v=wave,px=112,t=hour,gap=false,m=null)=>selectMacroRunner(p,local,m,v,px,now,gap,t);
 a.equal(call().runner.reason,'PAID_4H_LOCAL_EXHAUSTION_HOURLY_HELD');a.equal(call().trail,null);
 a.equal(call(w,wave,112,hour,false,macro).trail,macro);
 a.equal(call({...w,stop:106},wave,112,hour,false,macro).trail,null);
 for(const p of [{...w,paperMacroLocalExhaustionVersion:undefined},{...w,paperMacroLocalExhaustionPaper:false},{...w,partialStage:1,qtyOpen:75,partials:w.partials.slice(0,1)},{...w,partials:[{...w.partials[0],at:end-3600000}, {...w.partials[1],at:end-1800000}]}])a.equal(call(p).trail,local);
 a.equal(call(w,{...wave,frames:{'1h':{...h,event:'FALSE_BREAK'},'4h':four}}).trail,local);
 a.equal(call(w,{...wave,frames:{'1h':h,'4h':{...four,event:'INVALIDATION'}}}).trail,local);
 a.equal(call(w,wave,106).trail,local);
 a.equal(call(w,wave,112,hour.slice(1)).trail,local);
 a.equal(call(w,wave,112,hour,true).trail,local);
});

test('funded first lot corrects only a round-down that would place mechanical BE above a confirmed support',()=>{
 const cost=require('../js/strategy/paper-execution'),now=Date.now(),entry=.99644,liq1=1.0572228;
 const x={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperFundedLotVersion:1,paperFundedLotPaper:true,
   entry,initialStop:.952882175168,stop:.952882175168,leverage:11,liq1,liq2:1.1175274,target:1.25,
   openedSec:Math.floor((now-600000)/1000),qtyInitial:23,qtyOpen:23,remainingQty:23,remWeight:1,remainingFraction:1,
   partialStage:0,partials:[],realizedUsd:0,beTriggerRoePct:35,partialTakePct:25,
   sizingSnapshot:{orderRules:{minQty:1,maxQty:1000,stepSize:1,minNotional:5}}};
 const prior=E.transition(x,1.035,null,{}).position;
 const receipt={version:1,symbol:x.symbol,source:'BINANCE_USDM_CLOSED_1M',price:liq1,asOfMs:now,
   support:{value:.98087,confirmedAt:now-60000,at:now-120000}};
 const cfg={paperFundedLotSupport:receipt};
 const normal=E.transition(prior,liq1,null,{}), funded=E.transition(prior,liq1,null,cfg);
 a.equal(normal.events.find(e=>e.type==='LIQ1').qty,5);
 const fill=funded.events.find(e=>e.type==='LIQ1');
 a.equal(fill.qty,6);a.equal(fill.fundedLot.roundedDownQty,5);a.equal(funded.position.qtyOpen,17);
 a.ok(normal.position.stop>receipt.support.value&&funded.position.stop<receipt.support.value*.9995);
 a.ok(funded.position.stop>=x.initialStop);
 a.ok(funded.position.realizedUsd+cost.leg('LONG',entry,funded.position.stop,funded.position.qtyOpen).netUsd>=-1e-7);
 const second=E.transition(funded.position,x.liq2,null,cfg);
 a.equal(second.events.find(e=>e.type==='LIQ2').qty,5);
 a.equal(second.position.qtyOpen,12);
 // Verified stop still binds before another partial; never recreate a past fill.
 a.equal(E.transition(funded.position,funded.position.stop,null,cfg).close,'STOP 0x0 / ESCADA');
 const normalQty=(position,config=cfg,price=liq1)=>E.transition(position,price,null,config).events.find(e=>e.type==='LIQ1')?.qty;
 a.equal(normalQty({...prior,paperFundedLotVersion:undefined}),5);
 a.equal(normalQty({...prior,paperFundedLotPaper:false}),5);
 a.equal(normalQty({...prior,stop:1.01}),5);
 a.equal(normalQty({...prior,vacuumWarned:true}),5);
 a.equal(normalQty(prior,{paperFundedLotSupport:{...receipt,symbol:'OTHER'}}),5);
 a.equal(normalQty(prior,{paperFundedLotSupport:{...receipt,support:{...receipt.support,confirmedAt:now+1}}}),5);
 a.equal(normalQty(prior,{paperFundedLotSupport:{...receipt,support:{...receipt.support,value:.975}}}),5);
 a.equal(normalQty({...prior,qtyInitial:22,qtyOpen:22,remainingQty:22}),5);
 a.equal(normalQty({...prior,qtyInitial:24,qtyOpen:24,remainingQty:24}),6);
 // Catch-up quote crossing BOTH targets keeps the original stage sizes.
 const jump=E.transition(prior,x.liq2,null,{paperFundedLotSupport:{...receipt,price:x.liq2}});
 a.deepEqual(jump.events.filter(e=>e.qty).map(e=>e.qty),[5,5]);
});
test('funded mature-clock authority only changes newly pinned positions, never an installed stop or lost macro context',t=>{
 const surf=require('../cloud-worker/paper-structural-surf'),m=require('../cloud-worker/paper-mature-clock');
 const now=base+5*f,px=112,turn=[111,109,106,108,110].map((low,i)=>row('15m',base+i*f,low));
 const w={...initial,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,
  paperMaturityAuthorityVersion:1,stop:103,qtyOpen:50,partialStage:2,beLocked:true,realizedUsd:20,
  paperNetProtection:{source:'LIQ1_LEDGER_NET',price:102,realizedUsd:10},partials:[{type:'LIQ1',qty:25,at:base-1000},{type:'LIQ2',qty:25,at:base+f}]};
 const h={count:48,at:Math.floor(now/3600000)*3600000,close:110,event:'RANGE',expanding:false},four={...h,at:Math.floor(now/14400000)*14400000};
 const wave={symbol,now,tf:'1h',state:'SUSTAINED',frames:{'1h':h,'4h':four}};
 t.mock.method(m,'matureClock',()=>({tf:'1h',hour:{floor:104.5,baseAt:base,confirmedAt:base+f,n:1}}));
 const call=(p=w,v=wave,hasGap=false)=>surf.proposeTrailDecision(p,turn,null,px,now,[],{wave:v,hasGap});
 const live=call();a.equal(live.runner.reason,'PAID_CONFIRMED_HOUR_FLOOR');a.equal(live.trail,null);a.equal(w.stop,103);
 const pinned=call({...w,paperMaturityAuthorityVersion:undefined});a.ok(pinned.trail.stop>w.stop);a.equal(pinned.runner.maturityMode,'SHADOW_ONLY');
 a.ok(call(w,{...wave,frames:{'1h':{...h,event:'INVALIDATION'},'4h':four}}).trail.stop>w.stop);
 a.ok(call(w,wave,true).trail.stop>w.stop);
 a.ok(call({...w,paperNetProtection:null}).trail.stop>w.stop);
 a.equal(call({...w,stop:107}).trail,null);a.equal(w.stop,103);
});

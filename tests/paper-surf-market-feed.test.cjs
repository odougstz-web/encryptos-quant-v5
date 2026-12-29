const {test}=require('node:test');
const a=require('node:assert/strict');
const {createSurfMarketFeed,decodeDepth,decodeLiquidation,notableWalls}=require('../cloud-worker/paper-surf-market-feed');
const T=1800000000000,s='SKYAIUSDT';
function frame(now,u=1) {
 return {e:'depthUpdate',E:now,u,s,b:Array.from({length:8},(_,i)=>[String(100-i),i===0?'70':'1']),
 a:Array.from({length:8},(_,i)=>[String(101+i),i===0?'80':'1'])};
}
test('depth requires fresh, uncrossed exact snapshots and two observations of a wall',()=>{
 const x=decodeDepth(frame(T),T), y=decodeDepth(frame(T+2000,2),T+2000);
 a.equal(x.mid,100.5);a.equal(notableWalls(y,x,'ASK')[0].price,101);
 a.equal(notableWalls(y,x,'BID')[0].price,100);
 a.deepEqual(notableWalls(x,x,'ASK'),[]);
 a.equal(decodeDepth({...frame(T),a:[['99','10']]},T),null);
 a.equal(decodeDepth(frame(T),T+11000),null);
});
function force(at,side='BUY'){
 return {e:'forceOrder',E:at,o:{s,S:side,X:'FILLED',ap:'100',z:'3',T:at}};
}
test('liquidation sample uses cumulative fill not original size and maps both sides',()=>{
 a.equal(decodeLiquidation(force(T),T).side,'SHORT_LIQ');
 a.equal(decodeLiquidation(force(T,'SELL'),T).side,'LONG_LIQ');
 a.equal(decodeLiquidation(force(T),T).usd,300);
 a.equal(decodeLiquidation({...force(T),o:{...force(T).o,X:'NEW'}},T),null);
});
test('feed isolates per-symbol routes, deduplicates events and expires book frames',()=>{
 let time=T;const sockets=[];
 const feed=createSurfMarketFeed({now:()=>time,makeSocket:url=>{
  const handlers={};const sock={url,addEventListener:(name,fn)=>handlers[name]=fn,close(){},emit:(name,data)=>handlers[name]?.(data)};
  sockets.push(sock);return sock;
 }});
 feed.update([s]);a.equal(sockets.length,2);
 const [depth,liq]=sockets;
 const emit=(ws,stream,data)=>ws.emit('message',{data:JSON.stringify({stream,data})});
 a.ok(depth.url.includes('/public/stream?streams=skyaiusdt@depth20@500ms'));
 a.ok(liq.url.includes('/market/stream?streams=!forceOrder@arr'));
 depth.emit('open');liq.emit('open');
 emit(depth,'otherusdt@depth20@500ms',frame(time));
 a.equal(feed.snapshot(s).book,null);
 emit(depth,'skyaiusdt@depth20@500ms',frame(time));
 time+=2000;
 emit(depth,'skyaiusdt@depth20@500ms',frame(time,2));
 a.equal(feed.snapshot(s).book.topAskWalls[0].price,101);
 emit(liq,'!forceOrder@arr',force(time));
 emit(liq,'!forceOrder@arr',force(time));
 emit(liq,'!forceOrder@arr',force(time,'SELL'));
 a.deepEqual([feed.snapshot(s).liq.shortsUsd,feed.snapshot(s).liq.longsUsd,feed.snapshot(s).liq.count],[300,300,2]);
 time+=5100;a.equal(feed.snapshot(s).book,null);
 feed.close();a.equal(feed.snapshot(s).liq,null);
});

test('Top10 force-order coverage is pre-entry, stable across rank changes, per-symbol and causal',()=>{
 let time=T;const sockets=[];
 const feed=createSurfMarketFeed({now:()=>time,makeSocket:url=>{
  const handlers={};const sock={url,addEventListener:(name,fn)=>handlers[name]=fn,close(){},emit:(name,data)=>handlers[name]?.(data)};
  sockets.push(sock);return sock;
 }});
 feed.update([],['POWERUSDT']);a.equal(sockets.length,1);const ws=sockets[0];ws.emit('open');
 const send=d=>ws.emit('message',{data:JSON.stringify({stream:'!forceOrder@arr',data:d})});
 time+=2000;
 send({...force(time),o:{...force(time).o,s:'POWERUSDT'}});
 send({...force(time),st:2,o:{...force(time).o,s:'POWERUSDT'}});
 a.equal(feed.liquidationObservation('POWERUSDT').samples.length,1);
 a.equal(feed.liquidationObservation('POWERUSDT',time-1).samples.length,0);
 a.equal(feed.liquidationObservation(s),null);
 time+=1000;feed.update([s],['POWERUSDT','HOMEUSDT']);
 a.equal(sockets.length,2,'only new managed depth socket; same force socket');
 send({...force(time),o:{...force(time).o,s:'HOMEUSDT'}});
 a.equal(feed.liquidationObservation('HOMEUSDT').connectedAt,time);
 a.equal(feed.liquidationObservation('POWERUSDT').connectedAt,T);
 time=T+76000;
 const row=feed.completedMinute(T+60000,time);
 a.equal(row.symbols.POWERUSDT.coverageSec,60);a.equal(row.symbols.POWERUSDT.short[0],1);
 a.equal(row.symbols.HOMEUSDT.coverageSec,57);a.equal(row.symbols.HOMEUSDT.short[0],1);
 feed.update([s],['HOMEUSDT']);
 a.equal(feed.liquidationObservation('POWERUSDT'),null);
 a.equal(sockets.length,2);
 ws.emit('close');
 a.equal(feed.liquidationObservation('HOMEUSDT'),null);
});

test('completed archive is bounded global slots, one write per minute, no raw samples',async()=>{
 const {createLiquidationArchive}=require('../cloud-worker/paper-liquidation-archive');
 let time=T+76000;const writes=[];
 const arc=createLiquidationArchive({clock:()=>time,write:async(p,row)=>writes.push([p,row])});
 const feed={completedMinute:(end)=>({version:1,endMs:end,source:'USD_M_FORCE_ORDER_SAMPLE',symbols:{SKYAIUSDT:{coverageSec:60,short:[1,100,1,1,1],long:[0,0,null,null,null]}}})};
 a.equal(await arc.flush(feed),true);a.equal(await arc.flush(feed),false);a.equal(writes.length,1);
 time+=180*60000;a.equal(await arc.flush(feed),true);
 a.equal(writes[0][0],writes[1][0]);a.equal(arc.status().retentionMinutes,180);
});
test('liquidity lifecycle records genuine sampled short fills near PRE-window range and does not veto OI drop',()=>{
 const {describeLiquidationWave,appendWaveCheckpoint}=require('../cloud-worker/paper-liquidation-wave');
 const now=T+1800000+1000,at=now,ms={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
 const stream={closedWindow:(_s,tf,n,t)=>{
   const step=ms[tf],end=Math.floor(t/step)*step;
   return Array.from({length:n},(_,i)=>{
    const o=end-(n-i)*step,up=tf==='1m'&&t===now;
    return {marketSymbol:s,marketTf:tf,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:o,marketCloseTimeMs:o+step-1,marketObservedAtMs:o+step,open:up?102+i*.4:101,high:up?104:103,low:100,close:up?102.5+i*.5:102,volume:10000};
   });
 }};
 const pool={symbol:s,source:'BINANCE_USDM',model:'USDM_COHORT_V2',status:'ESTIMATED',generatedAt:now-100,latest:{end:now-1000,deltaUnits:-10,oiDeltaPct:-1,lsrDeltaPct:-2,lsr:.5}};
 const observation={symbol:s,source:'USD_M_FORCE_ORDER_SAMPLE',asOfMs:now,connectedAt:now-600000,samples:[{ts:now-60000,receivedAt:now-59900,side:'SHORT_LIQ',price:103.1,usd:1000}],windows:[{minutes:5,coverageSec:300,shortsUsd:1000,longsUsd:0,count:1}]};
 const input={symbol:s,now,price:104,stream,observation,pool,wave:{frames:{'5m':{event:'ACCEPTED'}}}};
 const out=describeLiquidationWave(input);a.equal(out.stage,'UPPER_SWEEP_OBSERVED_ACCEPTED');a.equal(out.nearShortUsd,1000,'overlapping levels never multiply sampled USD');a.equal(out.positioning.native.oiDeltaPct,-1);
 a.ok(out.regions.every(r=>r.knownAt<=now-300000));
 // A small short fill near an earlier ceiling plus acceptance of some
 // OTHER 5m structure cannot be labeled accepted at that ceiling.
 const below={closedWindow:(sym,tf,n,t)=>stream.closedWindow(sym,tf,n,t).map((b,i)=>tf==='1m'&&t===now?{...b,open:101+i*.4,close:102+i*.35}:b)};
 const unheld=describeLiquidationWave({...input,price:102.8,stream:below});
 a.equal(unheld.stage,'SHORT_SWEEP_UNCONFIRMED');a.equal(unheld.accepted,true);
 a.ok(unheld.regions.every(r=>!r.held));

 a.equal(describeLiquidationWave({...input,observation:{...observation,samples:[]}}).stage,'PRICE_UP_OI_DOWN_CAUSE_UNVERIFIED');
 a.equal(describeLiquidationWave({...input,observation:null}).stage,'LIQUIDATIONS_UNAVAILABLE');
 a.equal(describeLiquidationWave({...input,pool:{...pool,latest:{...pool.latest,deltaUnits:12,oiDeltaPct:1.2}},observation:{...observation,samples:[]}}).stage,'NEW_FUEL_COMPATIBLE');
 const points=appendWaveCheckpoint([],out,now-5*60000);a.equal(points[0].checkpoint,5);
 a.equal(appendWaveCheckpoint(points,out,now-5*60000),null);
});

test('native adjacent official OI contract evidence is available without liquidity heatmap or LSR, eAssets cannot impersonate it',()=>{
 const {cohorts}=require('../cloud-worker/usdm-cohorts');
 const {nativePositioning}=require('../cloud-worker/paper-liquidation-wave');
 const now=1800000000000+3000,end=Math.floor(now/900000)*900000,symbol='TESTUSDT';
 const pool=cohorts({source:'BINANCE_USDM',symbol,now,bars:[],oi:[
  {symbol,timestamp:end-900000,sumOpenInterest:'100'},
  {symbol,timestamp:end,sumOpenInterest:'110'}
 ]});
 a.equal(pool.status,'UNAVAILABLE');a.equal(pool.latest,null);a.equal(pool.positioningStatus,'OBSERVED_NATIVE_POSITIONING');
 a.equal(pool.positioningLatest.deltaUnits,10);
 const n=nativePositioning(pool,symbol,now,null);a.equal(n.native.source,'BINANCE_USDM_OI_CONTRACTS');a.equal(n.native.oiDeltaUnits,10);
 a.equal(nativePositioning(pool,'OTHERUSDT',now,null).native,null);
 a.equal(nativePositioning({...pool,positioningLatest:{...pool.positioningLatest,start:end-2*900000}},symbol,now,null).native,null);
 const bad=cohorts({source:'BINANCE_USDM',symbol,now,bars:[],oi:[{symbol,timestamp:end-1800000,sumOpenInterest:'100'},{symbol,timestamp:end,sumOpenInterest:'110'}]});
 a.equal(bad.positioningStatus,'UNAVAILABLE');
 const f={mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:now-500,observedAt:now-400,frames:{'5m':{sourceBatchMs:now-500,observedAt:now-400,oiDelta:0,gapMs:2000,oiWindow:{kind:'NATIVE_PANEL_OI_OBSERVATION_WINDOW',previousBatchMs:now-300500,sourceBatchMs:now-500,gapMs:300000,direction:'UP',changePct:5}}}};
 const e=nativePositioning(null,symbol,now,f);a.equal(e.native,null);a.equal(e.eassets.oiChange,'UP');a.equal(e.eassets.instantOiChange,'FLAT');
});

test('existing official 15m cohort supplies causal hourly positioning without a book; future, stale and incomplete path fail open',()=>{
 const {cohorts}=require('../cloud-worker/usdm-cohorts');
 const {nativePositioning}=require('../cloud-worker/paper-liquidation-wave');
 const H=3600000,now=1800000000000+3000,end=Math.floor((now-H)/H)*H,symbol='TESTUSDT';
 const oi=[0,1,4,24].map((h,i)=>({symbol,timestamp:end-h*H,sumOpenInterest:String(100+i*10),sumOpenInterestValue:String((100-i*10)*1000)}));
 const lsr=oi.map((r,i)=>({symbol,timestamp:r.timestamp,longShortRatio:String(.7+i*.2)}));
 const pool=cohorts({source:'BINANCE_USDM',symbol,now,bars:[],oi,lsr});
 a.equal(pool.status,'UNAVAILABLE');a.equal(pool.positioningPathStatus,'OBSERVED_NATIVE_HOURLY_PATH');
 const n=nativePositioning(pool,symbol,now,null);a.equal(n.hourly.end,end);a.equal(n.hourly.points[0].oi,100);a.equal(n.hourly.points[2].oi,120);a.equal(n.hourly.points[0].lsr,.7);
 a.equal(nativePositioning(pool,'OTHERUSDT',now,null).hourly,undefined);
 a.equal(nativePositioning({...pool,generatedAt:now+1},symbol,now,null).hourly,undefined);
 a.equal(nativePositioning({...pool,generatedAt:now-900001},symbol,now,null).hourly,undefined);
 const bad=cohorts({source:'BINANCE_USDM',symbol,now,bars:[],oi,lsr:lsr.slice(0,3)});a.equal(nativePositioning(bad,symbol,now,null).hourly,undefined);
});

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
 a.ok(liq.url.includes('/market/stream?streams=skyaiusdt@forceOrder'));
 depth.emit('open');liq.emit('open');
 emit(depth,'otherusdt@depth20@500ms',frame(time));
 a.equal(feed.snapshot(s).book,null);
 emit(depth,'skyaiusdt@depth20@500ms',frame(time));
 time+=2000;
 emit(depth,'skyaiusdt@depth20@500ms',frame(time,2));
 a.equal(feed.snapshot(s).book.topAskWalls[0].price,101);
 emit(liq,'skyaiusdt@forceOrder',force(time));
 emit(liq,'skyaiusdt@forceOrder',force(time));
 emit(liq,'skyaiusdt@forceOrder',force(time,'SELL'));
 a.deepEqual([feed.snapshot(s).liq.shortsUsd,feed.snapshot(s).liq.longsUsd,feed.snapshot(s).liq.count],[300,300,2]);
 time+=5100;a.equal(feed.snapshot(s).book,null);
 feed.close();a.equal(feed.snapshot(s).liq,null);
});

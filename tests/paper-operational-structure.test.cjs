const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {compute}=require('../js/market/operational-trendlines');
const {observeOperationalStructure,lineAt}=require('../cloud-worker/paper-operational-structure');
const {project}=require('../cloud-worker/paper-decision-diary');
const STEP=300000, now=1800000000000,symbol='ATUSDT';
function tape(tf='5m',n=80){
 const step={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000}[tf],end=Math.floor(now/step)*step;
 return Array.from({length:n},(_,i)=>{
   const open=100-i*.25+(i%8===3?2:0), close=open-.2;
   return {time:(end-(n-i)*step)/1000,marketOpenTimeMs:end-(n-i)*step,marketCloseTimeMs:end-(n-i-1)*step-1,marketObservedAtMs:end-(n-i-1)*step,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:tf,open,close,high:open+.2,low:close-.4};
 });
}
test('shared fit is causal, ignores unfinished candle and preserves pivot geometry',()=>{
 const a=tape(),p=compute(a,'5m',now/1000); assert.ok(p.activeLtb); assert.ok(p.activeLtb.touches>=3);assert.equal(p.closedAt,now/1000);
 const tail={...a.at(-1),time:now/1000,high:9999,low:.001};assert.deepEqual(compute([...a,tail],'5m',now/1000),p);
 assert.equal(compute(a.filter((_,i)=>i!==a.length-3),'5m',now/1000),null);
 assert.ok(lineAt(p.activeLtb,now/1000)>0);
});
test('worker uses same Desk geometry and does not infer from future, missing or spot rows',()=>{
 const rows=tape(),stream={closedWindow:(_,tf)=>tf==='5m'?rows:[]};
 const out=observeOperationalStructure({stream,symbol,now,price:78,setup:'E2',audit:{}});
 assert.equal(out.mode,'SHADOW_ONLY');assert.equal(out.frames['5m'].active.id,compute(rows,'5m',now/1000).activeLtb.id);
 const bad=observeOperationalStructure({stream:{closedWindow:()=>rows.map(b=>({...b,marketSource:'BINANCE_SPOT'}))},symbol,now,price:78,setup:'E2',audit:{}});
 assert.equal(bad.state,'DATA_UNAVAILABLE');
});
test('operational conflict remains shadow, and SOS/LSR-down correction is not a veto',()=>{
 const rows=tape(), stream={closedWindow:(_,tf)=>tf==='5m'?rows:[]};
 const audit={contextV1:{asOfMs:now,structure:{'1m':'INVALIDATION'}},microGate:{at:now,box:{state:'NO_CROSS'},micro:{state:'DEVOLVEU_TESTE_1M'}},waveLifecycle:{asOfMs:now,lsrTrend5m:'UP'},wyckoffContext:{observedAt:now,frames:{'5m':{status:'CLOSED_USDM',last:{type:'UTAD',at:now-STEP}}}}};
 const out=observeOperationalStructure({stream,symbol,now,price:78,setup:'E2',audit});
 assert.equal(out.state,'WAIT_DOMINANT_LINE_SHADOW');assert.equal(out.defer,undefined);
 const win=observeOperationalStructure({stream,symbol,now,price:78,setup:'E3',audit:{...audit,waveLifecycle:{asOfMs:now,lsrTrend5m:'DOWN'},wyckoffContext:{observedAt:now,frames:{'5m':{status:'CLOSED_USDM',last:{type:'SOS',at:now-STEP}}}}}});
 assert.equal(win.state,'SOS_PULLBACK_CONTEXT');assert.equal(win.defer,undefined);
});
test('both UI entry points load same pure module; legacy strategy export is unchanged',()=>{
 const desk=fs.readFileSync('desk.html','utf8'),chart=fs.readFileSync('chart.html','utf8'),engine=fs.readFileSync('js/market/trendlines-ltb.js','utf8');
 assert.match(desk,/operational-trendlines\.js/);assert.match(chart,/operational-trendlines\.js/);assert.match(desk,/EncryptosOperationalLines\?\.compute/);assert.match(engine,/ui\.autoPackCurrent = computeDisplayTrendlines/);assert.match(engine,/computeAutoTrendlines: computeAutoTrendlines/);
});

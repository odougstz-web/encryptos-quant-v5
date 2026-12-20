const {test}=require('node:test');
const assert=require('node:assert/strict');
const data=require('./fixtures/paper-sweep-skyai-20261220.json');
const {observeSweep,projectSweepContext,makeSweepArchive}=require('../cloud-worker/paper-sweep-context.js');
const symbol='SKYAIUSDT';
const get=tf=>data[tf].map(([openMs,closeMs,open,high,low,close,trades])=>({
  marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:tf,
  marketOpenTimeMs:openMs,marketCloseTimeMs:closeMs,marketObservedAtMs:closeMs+1,
  open,high,low,close,observedTrades:trades
}));
const stamp=time=>Date.parse('2026-12-20T'+time+'-03:00');
const scan=(time,one=get('1m'))=>observeSweep({
  symbol,one:one.filter(x=>x.marketOpenTimeMs<stamp(time)),
  five:get('5m').filter(x=>x.marketOpenTimeMs<stamp(time)),
  quarter:get('15m').filter(x=>x.marketOpenTimeMs<stamp(time)),now:stamp(time)
});

test('SKYAI USD-M replay: sweep, reclaim and resume are stamped at close, not retrospectively',()=>{
 assert.equal(scan('05:28:40').stage,'SWEPT');
 assert.equal(scan('05:30:40').stage,'SWEPT');
 assert.equal(scan('05:32:40').stage,'RECLAIMED');
 assert.equal(scan('05:55:40').stage,'RECLAIMED');
 const x=scan('05:56:40');
 assert.equal(x.stage,'RESUMED');
 assert.equal(x.at,stamp('05:56:00'));
 assert.deepEqual([x.lo,x.hi,x.defended,x.trigger,x.confirmationPrice,x.activity,x.macroAccepted],
   [0.07165,0.07562,0.07034,0.07507,0.07537,2.69,false]);
 assert.equal(scan('06:03:32').macroAccepted,true);
});

test('missing, spot and unfinished tapes never silently produce the diagnostic',()=>{
 const t='05:56:40', now=stamp(t), last=stamp('05:55:00');
 assert.equal(scan(t,[]).stage,'WARMUP');
 assert.equal(scan(t,get('1m').map(b=>b.marketOpenTimeMs!==last?b:{...b,marketSource:'BINANCE_SPOT'})).stage,'WARMUP');
 assert.equal(scan(t,get('1m').map(b=>b.marketOpenTimeMs!==last?b:{...b,marketObservedAtMs:now+1})).stage,'WARMUP');
 assert.notEqual(scan(t,get('1m').filter(b=>b.marketOpenTimeMs!==stamp('05:45:00'))).stage,'RESUMED');
});

test('projection retains original ranking and archive is throttled and bounded',async()=>{
 const now=stamp('06:03:32'), calls=[];
 const top10=Object.freeze([Object.freeze({symbol:'BTCUSDT'}),Object.freeze({symbol})]);
 const top5=Object.freeze([top10[1]]);
 const ctx=projectSweepContext({top10,top5,now,stream:{window:(s,tf)=>s===symbol?get(tf).filter(b=>b.marketOpenTimeMs<now):[]}});
 assert.equal(ctx.bySymbol[symbol].rank10,2);
 assert.equal(ctx.bySymbol[symbol].rank5,1);
 assert.equal(ctx.bySymbol.BTCUSDT.stage,'WARMUP');
 assert.equal(ctx.mode,'OBSERVATION_ONLY');
 const write=makeSweepArchive(async(...a)=>{calls.push(a);return true;});
 await write(ctx,12);await write(ctx,13);
 assert.equal(calls.length,1);
 assert.match(calls[0][0],/^paper_sweep_context_v1\/\d+$/);
 assert.ok(Number(calls[0][0].split('/')[1])<576);
 assert.deepEqual(Object.keys(calls[0][2].bySymbol),[symbol]);
});

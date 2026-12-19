'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createLiquidityContextObserver}=require('../js/strategy/paper-liquidity-context-shadow');
const symbol='INITUSDT', tf='5m';
const barClose=1797600000;
const now=barClose*1000+15_000;
function row(over={}) {
 return {'range_level:5m':1,'ema_trend:5m':4,'oi_trend:5m':2,'lsr_trend:5m':-1,
   'exp_btc:5m':7,'trades_minute:1m':1400,'rsi:5m':62,'trades_level:5m':3,
   'range_level:1m':5,'range_level:15m':4,...over};
}
function frame(ts, fields, keys=[symbol], source='CloudNeutral-F1Copy') {
 return {schema:'encryptos.eassets.v2.matrix500',source,ts,stagesSummary:{nativeTopOrder:keys},
   coins:{[symbol]:row(fields)},matrix:{cols:['rng5'],rows:{[symbol]:[5]}}};
}
function fresh(before={},after={}) {
 const o=createLiquidityContextObserver();
 assert.equal(o.ingest(frame(now-60_000,{'range_level:5m':5,'ema_trend:5m':0,...before}),now-60_000),true);
 assert.equal(o.ingest(frame(now,after),now),true);return o;
}
function observe(o,params={}) {return o.observe({symbol,tf,side:'LONG',nowMs:now,...params});}
function trigger(setup='E1', over={}) {return {status:'PASS',source:'BINANCE_USDM',symbol,tf,side:'LONG',triggerCloseSec:barClose,setup,eventId:'evt',...over};}
test('uses native 5m and EMA Trend change, not stale 1m or matrix aliases',()=>{
 const v=observe(fresh(),{trigger:trigger()});
 assert.equal(v.state,'RELEASE_WITH_SUPPORT');
 assert.equal(v.observed.range,1);assert.equal(v.previous.range,5);
 assert.equal(v.emaTurn,true);assert.equal(v.flowSupports,true);
 assert.equal(v.mode,'SHADOW_ONLY');assert.equal(v.approved,undefined);
 assert.equal(observe(fresh(),{tf:'15m'}).state,'COMPRESSED_WATCH');
});
test('missing native fields stay unknown, not neutral or borrowed from 1m',()=>{
 const v=observe(fresh({}, {'range_level:5m':undefined,'ema_trend:5m':null,'oi_trend:5m':'','lsr_trend:5m':false}));
 for(const x of [v.observed.range,v.observed.ema,v.observed.oi,v.observed.lsr,v.emaTurn,v.rangeRelease,v.flowSupports])assert.equal(x,null);
});
test('drop alone does not prove breakout; wrong source, period, side and candle are excluded',()=>{
 for(const t of [undefined,trigger('E1',{source:'BINANCE_SPOT'}),trigger('E1',{tf:'1m'}),
   trigger('E3',{side:'SHORT'}),trigger('E1',{triggerCloseSec:barClose-300}),trigger('E1',{symbol:'OTHERUSDT'})]){
  assert.equal(observe(fresh(),{trigger:t}).state,'RANGE_DROPPED_WITHOUT_BREAKOUT_PROOF');
 }
});
test('tracks E2 without a range drop, E3 with opposite flow stays mixed',()=>{
 assert.equal(observe(fresh({'range_level:5m':2}),{trigger:trigger('E2')}).state,'DEFENDED_RETEST_CONTEXT');
 assert.equal(observe(fresh({}, {'exp_btc:5m':-2}),{trigger:trigger('E3')}).state,'RELEASE_MIXED_CONTEXT');
});
test('SHORT requires opposing evidence but OI still measures participation',()=>{
 const o=fresh({'ema_trend:5m':2},{'ema_trend:5m':-4,'lsr_trend:5m':1,'exp_btc:5m':-3});
 const v=observe(o,{side:'SHORT',trigger:trigger('E3',{side:'SHORT'})});
 assert.equal(v.state,'RELEASE_WITH_SUPPORT');assert.equal(v.emaTurn,true);
});
test('no future, duplicate, older, cross-source or gapped confirmation',()=>{
 const o=fresh();assert.equal(o.ingest(frame(now,{}),now),false);
 assert.equal(o.ingest(frame(now+5000,{}),now),false);
 assert.equal(o.ingest(frame(now-70_000,{}),now),false);
 assert.equal(observe(o,{nowMs:now+120_001}).state,'UNAVAILABLE');
 assert.equal(o.ingest(frame(now+240_000,{}),now+240_000),true);
 assert.equal(observe(o,{nowMs:now+240_000}).previous,null);
 assert.equal(o.ingest(frame(now+300_000,{},[symbol],'CloudNeutral-Panel'),now+300_000),true);
 assert.equal(observe(o,{nowMs:now+300_000}).previous,null);
});
test('ignores symbols outside native Top 35 and never mutates collector payload',()=>{
 const o=createLiquidityContextObserver();
 const p=frame(now,{},[...Array.from({length:35},(_,i)=>'ASSET'+i+'USDT'),symbol]);
 const frozen=JSON.stringify(p);o.ingest(p,now);
 assert.equal(observe(o).state,'UNAVAILABLE');assert.equal(JSON.stringify(p),frozen);
});
test('book unknown is distinct from genuine zero room; stale or other contract rejected',()=>{
 const c={status:'OBSERVED',sameContract:true,roomRR:0,wallPrice:12,bookAt:now};
 assert.deepEqual(observe(fresh(),{corridor:c}).room,{state:'OBSERVED',roomRR:0,wallPrice:12});
 for(const z of [{bookAt:now-75_001},{bookAt:now+1},{sameContract:false}]){
  assert.deepEqual(observe(fresh(),{corridor:{...c,...z}}).room,{state:'UNKNOWN'});
 }
});
test('worker attaches observer only after candidate audit, in diagnostics',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 const i=src.indexOf('const liquidityContextShadow = liquidityContextObserver.observe');
 assert.ok(i>src.indexOf('const res = await auditCandidateFull'));
 assert.equal((src.match(/liquidityContextShadow/g)||[]).length,6);
 assert.match(src,/scannedQueue\.push\(liquidityContextShadow \? \{\.\.\.res\.radarEntry,liquidityContextShadow\}/);
 assert.doesNotMatch(src,/res\.radarEntry\.liquidityContextShadow\s*=/);
});

const {test}=require('node:test'),a=require('node:assert/strict');
const {projectTimelineContext,projectTimelineTop5}=require('../cloud-worker/timeline-context-fusion');
const T=1800000000000;
const frame=(fields={})=>({sourceBatchMs:T-1000,observedAt:T-900,ema:'POSITIVE',
  recentEmaTransitions:[{from:'NEGATIVE',to:'POSITIVE',at:T-1000,previousAt:T-60000}],expBtc:2,
  range:0,rangePrevious:5,...fields});
const snap=frames=>({mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:T-1000,observedAt:T-900,frames});
test('no history or prior observation cannot manufacture reversal or entry',()=>{
 const r=projectTimelineContext(snap({'1m':frame({recentEmaTransitions:[]})}),null,T);
 a.equal(r.phase,'MONITORING');a.equal(r.frames['1m'].emaTransition,null);
 a.equal(r.frames['1m'].historicalSamples,0);a.equal(r.frames['1m'].oiTrend,null);
 a.equal(r.fired,undefined);a.equal(r.score,undefined);
});
test('1m leads regardless of contradictory 5m or higher TF, explicit zero survives',()=>{
 const r=projectTimelineContext(snap({'1m':frame(),'5m':frame({ema:'NEGATIVE'}),'4h':frame({ema:'NEUTRAL'})}),null,T);
 a.equal(r.phase,'REVERSAL_CONTEXT_UP');a.equal(r.continuationEma,'NEGATIVE');
 a.deepEqual(r.frames['1m'].rangeTransition,{from:5,to:0});
 a.equal(r.frames['4h'].liveEma,'NEUTRAL');a.equal(r.frames['1W'].historicalStatus,'MISSING');
});
test('stale/future observations and future history never become current reversal',()=>{
 a.equal(projectTimelineContext(snap({'1m':frame()}),null,T+121000).phase,'UNAVAILABLE');
 a.equal(projectTimelineContext(snap({'1m':frame()}),null,T-950).phase,'UNAVAILABLE');
 const r=projectTimelineContext(snap({'1m':frame({recentEmaTransitions:[{from:'NEGATIVE',to:'POSITIVE',at:T+1,previousAt:T-1000}]})}),
 {frames:{'4h':{lastObservedAt:T+1,samples:600,ema:'POSITIVE'}}},T);
 a.equal(r.phase,'MONITORING');a.equal(r.frames['4h'].historicalSamples,0);
});
test('history is context only and existing Top5 order remains exact',()=>{
 const h={frames:{'4h':{status:'PARTIAL',lastObservedAt:T-3600000,samples:18,ema:'POSITIVE'}},cacheStatus:'LOADED'};
 const rows=[{symbol:'BUSDT'},{symbol:'AUSDT'}];
 const r=projectTimelineTop5(rows,{'BUSDT':{__timelineContext:snap({'1m':frame()})}}, {context:()=>h},T);
 a.deepEqual(r.map(x=>x.symbol),['BUSDT','AUSDT']);a.equal(r[1].phase,'UNAVAILABLE');
 a.equal(r[1].frames['4h'].historicalSamples,18);a.equal(r[1].frames['4h'].liveEma,null);
});
test('neutral and zero are observations, not missing values; no RSI filter or LSR veto',()=>{
 const r=projectTimelineContext(snap({'1m':frame({ema:'NEUTRAL',oiTrend:0,lsrTrend:0,expBtc:0,tradesChange:0,rsi:99})}),null,T);
 a.equal(r.frames['1m'].liveEma,'NEUTRAL');a.equal(r.frames['1m'].oiTrend,'FLAT');a.equal(r.frames['1m'].activity,'FLAT');
 a.equal(r.phase,'MONITORING');a.equal(r.veto,undefined);
});
test('open timeline covers canonical open or closing positions outside original Top5 without expanding candidate list',()=>{
 const {projectTimelineOpen}=require('../cloud-worker/timeline-context-fusion');
 const p={x:{symbol:'AUSDT',status:'OPEN'},y:{symbol:'BUSDT',status:'CLOSING'},z:{symbol:'CUSDT',status:'CLOSED'},d:{symbol:'AUSDT',status:'OPEN'}};
 const x=projectTimelineOpen(p,{AUSDT:{__timelineContext:snap({'1m':frame()})}},{context:()=>null},T);
 a.deepEqual(x.map(v=>v.symbol),['AUSDT','BUSDT']);
 a.equal(x[0].frames['1m'].rangeLevel,0);a.equal(x[1].phase,'UNAVAILABLE');
});
test('all native panel symbols get context without modifying original Top5 or expanding universe',()=>{
 const {projectTimelinePanel}=require('../cloud-worker/timeline-context-fusion');
 const coins={AUSDT:{__timelineContext:snap({'1m':frame()})},BUSDT:{__timelineContext:snap({'5m':frame()})},BAD:{}};
 const p=projectTimelinePanel(coins,{context:()=>null},T);
 a.deepEqual(p.map(r=>r.symbol),['AUSDT','BUSDT']);
 a.equal(p[0].phase,'REVERSAL_CONTEXT_UP');a.equal(p[1].frames['5m'].liveStatus,'OBSERVED');
 a.equal(p[1].phase,'UNAVAILABLE');
 a.deepEqual(projectTimelineTop5([{symbol:'BUSDT'}],coins,{context:()=>null},T).map(r=>r.symbol),['BUSDT']);
});
test('five priority frames, daily and optional frames remain visible but never required',()=>{
 const r=projectTimelineContext(snap({'1m':frame(),'1D':frame(),'4h':frame()}),null,T);
 a.deepEqual(r.priority.core,['1m','5m','15m','1h','4h']);
 a.deepEqual(r.priority.optional,['1D','30m','1W']);
 a.deepEqual(r.priority.observedCore,['1m','4h']);
 a.deepEqual(r.macro.liveFrames,['4h']);a.equal(r.frames['1D'].liveStatus,'OBSERVED');
 a.equal(r.phase,'REVERSAL_CONTEXT_UP');
});

test('OI interval observation is causal and separate from an unchanged fast sample',()=>{
 const a0=T-1000,w={kind:'NATIVE_PANEL_OI_OBSERVATION_WINDOW',sourceBatchMs:a0,previousBatchMs:a0-300000,gapMs:300000,direction:'UP',changePct:4};
 const x=projectTimelineContext(snap({'5m':frame({oiDelta:0,oiWindow:w})}),null,T).frames['5m'];
 a.equal(x.oiChange,'FLAT');a.equal(x.oiWindow.direction,'UP');a.equal(x.oiWindow.gapMs,300000);
 for(const invalid of [{...w,previousBatchMs:a0+1},{...w,sourceBatchMs:T+1},{...w,direction:'DOWN'}]){
  a.equal(projectTimelineContext(snap({'5m':frame({oiWindow:invalid})}),null,T).frames['5m'].oiWindow,null);
 }
});

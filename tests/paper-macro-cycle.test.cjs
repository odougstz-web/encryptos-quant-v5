'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {describeCycle,readMacroCycle}=require('../cloud-worker/paper-macro-cycle');
const symbol='TESTUSDT',now=1800000000000,ms={'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const leg=[100,102,99,101,103,107,105,103,104,108,112,109,107,108,115,119,116,114,115,117];
const damage=leg.concat([112,108,105,104,102,103,104,105]);
const newBase=leg.concat([112,108,105,103,102,104,108,107,105,108,110,111]);
function rows(prices,tf='1h'){
 const step=ms[tf],end=Math.floor(now/step)*step;
 return prices.map((c,i)=>{const t=end-(prices.length-i)*step;return {time:t/1000,marketSymbol:symbol,marketTf:tf,marketSource:'BINANCE_USDM',
  marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,marketObservedAtMs:t+step,
  open:c,high:c+.5,low:c-.5,close:c};});
}
test('same prior rise distinguishes an intact pullback, expansion, damage and a new defended base',()=>{
 const mature=describeCycle(rows(leg));a.equal(mature.state,'MATURE_PULLBACK_FLOOR_HELD');a.equal(mature.leg.defendedFloor.price,106.5);
 a.equal(describeCycle(rows(leg.concat([120,121]))).state,'RENEWED_EXPANSION');
 const failed=describeCycle(rows(damage));a.equal(failed.state,'POST_WAVE_REBOUND_UNRECLAIMED');a.equal(failed.leg.recoveredFloor,false);
 const recovered=describeCycle(rows(newBase));a.equal(recovered.state,'NEW_BASE_AFTER_FAILURE');a.ok(recovered.leg.newDefendedLow.price>recovered.leg.lowAfterFailure);
 a.equal(describeCycle(rows(newBase.slice(0,-4))).state,'RECLAIM_PENDING');
});
test('compression is only a watch and does not imply future direction; a young range can accept upward before a confirmed mature leg',()=>{
 const compressed=rows([100,108,100,110,101,111,103,105,103,105,103,105]);
 const r=describeCycle(compressed);a.equal(r.state,'COMPRESSION_WATCH');a.equal(r.leg,null);a.ok(r.range.compressed);
 const breakout=describeCycle(rows([100,101,102,101,100,101,101,102,101,100,101,103]));a.equal(breakout.state,'RANGE_UPPER_ACCEPTED');
});
test('macro damage does not erase an actual local new expansion or imply a veto',()=>{
 const stream={closedWindow:(s,tf)=>s!==symbol?[]:tf==='4h'?rows(damage,tf):tf==='15m'?rows(leg.concat([120,121]),tf):[]};
 const r=readMacroCycle({stream,symbol,now});
 a.equal(r.state,'LOCAL_EXPANSION_IN_DAMAGED_MACRO');a.deepEqual(r.failureFrames,['4h']);a.equal(r.mode,'SHADOW_ONLY');a.equal(r.defer,undefined);
 a.ok(r.missingFrames.includes('1h'));
});
test('conflicting observed cycles remain separate; daily-only history is not evidence of no cycle',()=>{
 const stream={closedWindow:(s,tf)=>tf==='4h'?rows(damage,tf):tf==='1h'?rows(leg,tf):[]};
 a.equal(readMacroCycle({stream,symbol,now}).state,'TIMEFRAME_CONFLICT');
 const daily={closedWindow:(s,tf)=>tf==='1d'?rows(Array.from({length:14},(_,i)=>100+(i%2)),tf):[]};
 a.equal(readMacroCycle({stream:daily,symbol,now}).state,'MACRO_HOURLY_UNAVAILABLE');
});
test('future, wrong market, non-native or noncontiguous tape cannot classify or infer accumulation',()=>{
 const frame=rows(leg,'4h');for(const invalid of [
 [...frame.slice(0,-1),{...frame.at(-1),marketObservedAtMs:now+1}],
 [...frame.slice(0,-1),{...frame.at(-1),marketSource:'BINANCE_SPOT'}],
 [...frame.slice(0,-1),{...frame.at(-1),marketTransport:'UNKNOWN'}],
 frame.filter((_,i)=>i!==8)]){
 const stream={closedWindow:(s,tf)=>tf==='4h'?invalid:[]};
 a.equal(readMacroCycle({stream,symbol,now}).state,'MACRO_UNAVAILABLE');
 }
});
test('liquidation and positioning evidence stays separate, symbol/time scoped and never fabricates direction',()=>{
 const stream={closedWindow:()=>[]},liquidationWave={symbol,asOfMs:now,positioning:{native:{deltaUnits:5}},accepted:true,stage:'SQUEEZE_ACCEPTED'};
 const r=readMacroCycle({stream,symbol,now,liquidationWave});a.equal(r.liquidationAccepted,true);a.deepEqual(r.positioning,liquidationWave.positioning);a.equal(r.state,'MACRO_UNAVAILABLE');
 a.equal(readMacroCycle({stream,symbol,now,liquidationWave:{...liquidationWave,asOfMs:now-1}}).positioning,null);
});

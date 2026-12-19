'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {evaluateLegacyLongEntry}=require('../js/strategy/legacy-paper-long-v14.cjs');
const fixture=fs.readFileSync(path.join(__dirname,'fixtures/legacy-paper-long-v14.txt'),'utf8');
const oracle=new Function('input',`
 const {candidate,fClosed,fLive,closedBar,liveBar,curPx,boxHigh,effDistBaseAtr,closedTaker,ema21,
 distEma29Pct,anyLtbBroken,lowerWickPct,plan4h,derivedEb,hftJump,candleShieldVeto}=input;
 const ENGINE_CATALOG={};
 const BUCKET_META={E1_WAVE_START:{engineKey:'E1_BOX_IGNITION'},E2_PULLBACK:{engineKey:'E2_RELOAD_INCUBATOR'},
 E3_NEW_OPPORTUNITY:{engineKey:'E3_SWEEP_LTB'}};
 const clamp=(v,l,h)=>!Number.isFinite(Number(v))?l:(v<l?l:v>h?h:v);
 ${fixture}
 return {winner,candidates:candidatesE,scores:{E1:scoreE1,E2:scoreE2,E3:scoreE3},
  triadPowerConfirmed,releaseNow,reloadSignal,springOr2ndWave};
`);
const base=(bucket='E1_WAVE_START')=>({
 side:'LONG', candidate:{bucket,bucketState:'TRIGGERED',oiEff:0.35,maxTl:0,trMin1:749,
  hasSolidCause:false,accum:{maxRng:3},lsrSqueezeActive:false},
 curPx:100,boxHigh:101,effDistBaseAtr:1,closedTaker:1.01,ema21:100,distEma29Pct:0,
 anyLtbBroken:false,lowerWickPct:0,derivedEb:1,hftJump:1.22,
 closedBar:{open:100,close:99},liveBar:{open:101,close:100},candleShieldVeto:null});
test('E1: historical live release and continuation without the new closed breakout',()=>{
 const data={...base(),fLive:{rangeReleaseUp:true}};
 assert.equal(evaluateLegacyLongEntry(data).winner.key,'E1_BOX_IGNITION');
 assert.equal(evaluateLegacyLongEntry(data).readyToEnter,true);
});
test('E2: historical Wyckoff LPS path needs no new breakout or taker spike',()=>{
 const result=evaluateLegacyLongEntry({...base('E2_PULLBACK'),fClosed:{wyckoffReaccumSweepLps:true},distEma29Pct:4});
 assert.equal(result.winner.key,'E2_RELOAD_INCUBATOR');
 assert.equal(result.readyToEnter,true);
});
test('E3: historical spring is eligible without a new box',()=>{
 const result=evaluateLegacyLongEntry({...base('E3_NEW_OPPORTUNITY'),fLive:{wyckoffSpringBull:true}});
 assert.equal(result.winner.key,'E3_SWEEP_LTB');
 assert.equal(result.readyToEnter,true);
});
test('legacy LONG only; missing data does not simulate fills; original shields still hold',()=>{
 for (const i of [{...base(),side:'SHORT'},{...base(),liveBar:null}])
  assert.equal(evaluateLegacyLongEntry(i).status,'NOT_COMPARABLE');
 for(const v of [{candleShieldVeto:'Rejeição'},{finalShieldVeto:'Parede ASK'},{derivedEb:0}])
  assert.equal(evaluateLegacyLongEntry({...base(),fLive:{rangeReleaseUp:true},...v}).readyToEnter,false);
});
test('decision and tiebreak parity with verbatim v1.4 source at 1536 combinations',()=>{
 let count=0;
 for(const bucket of ['E1_WAVE_START','E2_PULLBACK','E3_NEW_OPPORTUNITY'])
 for(let mask=0;mask<512;mask++){
  const i=base(bucket);
  const b=(n)=>Boolean(mask&(1<<n));
  i.candidate.hasSolidCause=b(0); i.fLive={rangeReleaseUp:b(1),wyckoffReaccumSweepLps:b(2),wyckoffSpringBull:b(3)};
  i.anyLtbBroken=b(4); i.derivedEb=b(5)?1:0; i.closedTaker=b(6)?1.04:1;
  i.candidate.lsrSqueezeActive=b(7); i.candleShieldVeto=b(8)?'Rejeição':null;
  i.liveBar.close=i.closedBar.close;
  const expected=oracle(i), actual=evaluateLegacyLongEntry(i);
  for(const k of Object.keys(expected)) assert.deepEqual(actual[k],expected[k]);
  assert.equal(actual.readyToEnter,expected.winner.triggered&&!i.candleShieldVeto);
  count++;
 }
 assert.equal(count,1536);
});

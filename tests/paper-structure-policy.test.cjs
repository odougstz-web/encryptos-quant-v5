'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Control=require('../js/core/engine-control-config');
const S=require('../js/strategy/shared-e123-decision');
const tf='5m',step=300,end=1800000;
const nowMs=(end+20)*1000;
const desk=mtf=>Control.normalize({mtf:{travelMode:'CANONICAL_WYCKOFF',useLearnedTimeframe:true,...mtf}});
test('INIT replay identity: 1h profile stays visible, never substitutes the 5m entry; 15m does not overrule Desk either',()=>{
  for(const trained of ['1h','4h','15m','1m']){
    const t=Control.resolvePaperEntryTimeframes('5m',trained,desk());
    assert.equal(t.entryTf,'5m');assert.equal(t.confirmationTf,'1h'); assert.equal(t.profileTimeframe,trained);
    assert.equal(t.profileCompatible,false);assert.equal(t.learnedTimeframeUsed,false);
  }
  assert.equal(Control.resolvePaperEntryTimeframes('5m','5m',desk()).profileCompatible,true);
  assert.equal(Control.resolvePaperEntryTimeframes('1h','1h',desk({travelMode:'CUSTOM_MATRIX',entryTf:'1h'})).entryTf,'5m');
  assert.equal(Control.resolvePaperEntryTimeframes('1h','1h',desk(),{mtfEnabled:false}).entryTf,'5m');
  assert.equal(Control.resolvePaperEntryTimeframes('15m','1h',desk({travelMode:'SWING_MEGA_RUNNER'})).entryTf,'15m');
  assert.equal(Control.resolvePaperEntryTimeframes('5m','1m',desk({travelMode:'FAST_HFT_SCALP'})).entryTf,'5m');
  assert.equal(Control.resolvePaperEntryTimeframes('1m','1h',desk({travelMode:'FAST_HFT_SCALP',entryTf:'1m'})).entryTf,'1m');
});
test('only the confirmed E1 winner can inherit root; a fallback E2 cannot',()=>{
 const base={approved:true,bucket:'E1_WAVE_START',rootFivePillarsApproved:true,strategy:'E1'};
 assert.equal(S.isConfirmedRoot(base),true);assert.equal(S.isConfirmedRoot({...base,strategy:'E2'}),false);
 assert.equal(S.isConfirmedRoot({...base,rootFivePillarsApproved:false}),false);
});
test('observed Taker zero stays real; proxy, spot and missing values cannot approve Paper',()=>{
 const base={ratio:1.65,minimum:1.15,wick:10,requireMeasuredTaker:true,strategy:'E3'};
 assert.equal(S.measuredTaker({marketSource:'BINANCE_USDM',volume:100,observedBuyQuote:0}),true);
 assert.equal(S.measuredTaker({marketSource:'BINANCE_SPOT',volume:100,observedBuyQuote:90}),false);
 assert.equal(S.measuredTaker({marketSource:'BINANCE_USDM',volume:100,observedBuyQuote:null}),false);
 assert.equal(S.evaluateTakerContext({...base,realTaker:false}).mode,'WAIT_DATA');
 assert.equal(S.evaluateTakerContext({...base,realTaker:true}).approved,true);
});
function fixture(kind,side){
 const shelf=(c,i)=>({time:end-(25-i)*step,marketSource:'BINANCE_USDM',open:c-0.03,close:c,low:c-0.12,high:c+0.12});
 let v;
 if(kind==='E3'||kind==='E1'){
  v=Array.from({length:25},(_,i)=>shelf(i<12?(kind==='E3'?(i<8?100:106):(i%2===0?101.5:105.5)):106.75+(i%2)*0.15,i));
  Object.assign(v[24],{open:106.95,close:107.2,low:106.8,high:107.25});
 }else{
  v=Array.from({length:25},(_,i)=>shelf(i<21?104.85:105.4,i));
  Object.assign(v[24],{open:105.05,close:105.52,low:104.95,high:105.6});
 }
 if(side==='SHORT') v=v.map(b=>({...b,open:220-b.open,close:220-b.close,low:220-b.high,high:220-b.low}));
 return v;
}
for(const side of ['LONG','SHORT']) for(const model of ['E1','E2','E3']) test(model+' '+side+' structure uses only real closed adjacent bars',()=>{
 const candles=fixture(model,side);
 const opts={candles,side,tf,atr:1,asOfSec:end+20,entry:candles.at(-1).close};
 const yes=S.observePaperStructure(opts);
 assert.equal(yes[model],true,JSON.stringify(yes));
 assert.equal(yes.triggerCloseSec,end);
 const live={...candles.at(-1),time:end,close:170};
 assert.deepEqual(S.observePaperStructure({...opts,candles:[...candles,live]}),yes);
 assert.equal(S.observePaperStructure({...opts,candles:candles.map((b,i)=>i===5?{...b,marketSource:'BINANCE_SPOT'}:b)}).status,'INSUFFICIENT_DATA');
 assert.equal(S.observePaperStructure({...opts,candles:candles.filter((_,i)=>i!==5)}).status,'INSUFFICIENT_DATA');
 if(model==='E1')assert.equal(yes.E3,false,'an initial release is not automatically a second wave');
 if(model==='E3') assert.equal(S.observePaperStructure({...opts,candles:fixture('E1',side)}).E3,false);
});
test('EMA exception requires current same-contract firm wall, valid real stop, floor, and actual approved setup/flow',()=>{
 const side='LONG',candles=fixture('E3',side), entry=candles.at(-1).close,stop=106.55;
 const own={price:110,distPct:100,exchanges:['BINANCE_PERP'],isFirm:true};
 const book={ok:true,ts:nowMs-6500,refPrice:entry,topAskWalls:[
    {...own,price:entry-.04},{...own,price:entry+.13,isFirm:false},own
 ]};
 const structure=S.observePaperStructure({candles,side,tf,atr:1,asOfSec:end+20,entry});
 const corridor=S.observePaperCorridor({liq:book,side,entry,stop,nowMs});
 assert.equal(corridor.wallPrice,110);
 assert.ok(corridor.roomPct < 3,'actual distance is not book distPct metadata');
 const input={strategy:'E3',side,tf,structure,corridor,entry,stop,rrToTarget:3,minimum:1.25,
  baseDistAtr:2,routeApproved:true,flowApproved:true,nowMs,routeTriggerOpenSec:end-step};
 assert.equal(S.canUseStructureInsteadOfEma(input),true);
 for(const changed of [
  {flowApproved:false},{routeApproved:false},{strategy:'E1'},{rrToTarget:0.9},{stop:106.95},
  {nowMs:nowMs+80000},{routeTriggerOpenSec:end-2*step},{tf:'15m'},{corridor:{...corridor,sameContract:false}},
  {corridor:{...corridor,wallPrice:entry-0.1}},{baseDistAtr:4},
  {structure:{...structure,E3:false}},{corridor:{status:'UNKNOWN'}}
 ]) assert.equal(S.canUseStructureInsteadOfEma({...input,...changed}),false,JSON.stringify(changed));
 assert.equal(S.observePaperCorridor({liq:{...book,ts:nowMs+1},side,entry,stop,nowMs}).status,'UNKNOWN');
});

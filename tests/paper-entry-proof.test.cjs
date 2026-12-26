'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeEntryProof,applyEntryProof,WAIT_HOUR,WAIT_BOX}=require('../cloud-worker/paper-entry-proof');
const now=1800000000000,symbol='TESTUSDT';
const step={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const frame=(tf,price=110)=>({closedAt:Math.floor(now/step[tf])*step[tf],lastClose:99,state:'BELOW_ACTIVE_LINE',active:{projected:price,touches:3}});
function input(setup='E1'){
 const one={marketSymbol:symbol,marketTf:'1m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:now-60000,marketCloseTimeMs:now-1,marketObservedAtMs:now,open:99,close:100,high:102,low:98,volume:100,observedBuyQuote:40};
 const prior={symbol,positionId:'P1',reason:'STOP LOSS',setup:'E3',closedMs:now-3600000,netUsd:-1,exit:99};
 return {setup,symbol,now,price:101,prior,stream:{closedWindow:()=>[one]},micro:{at:now,setup,independent:false,micro:{closeAt:now,state:'ACIMA_TETO_1M'},box:{state:'ABOVE',ceiling:99}},
 macro:{symbol,asOfMs:now,state:'MATURE_WAVE_INTACT',frames:{'1h':{lastClosedAt:now,range:{ceiling:100}},'4h':{lastClosedAt:now,state:'RANGE_LOWER_LOST'}}},
 operational:{symbol,asOfMs:now,setup,frames:Object.fromEntries(Object.keys(step).map(tf=>[tf,frame(tf)]))},
 episode:{symbol,asOfMs:now,priorPositionId:'P1',floor:{state:'ORIGINAL_FLOOR_LOST'}},legacyReceipt:{symbol,decidedMs:now,ltbProof:{breakMs:now-3*3600000}},ignition:{symbol,asOfMs:now,demand:{volumeRatio:.6}}};
}
test('E1 cross-setup cannot call a wick above the hourly ceiling a fresh accepted break',()=>{const x=input();a.equal(observeEntryProof(x).reason,WAIT_HOUR);a.equal(observeEntryProof({...x,micro:{...x.micro,independent:true}}).defer,false);a.equal(observeEntryProof({...x,price:99}).defer,false);});
test('E3 prior hard loss and old proof, closed box returned at live quote below two real diagonals',()=>{const x=input('E3');x.price=99.5;x.micro.box.ceiling=99.8;a.equal(observeEntryProof(x).reason,WAIT_BOX);a.equal(observeEntryProof({...x,price:100}).defer,false);a.equal(observeEntryProof({...x,legacyReceipt:{...x.legacyReceipt,ltbProof:{breakMs:now-1}}}).defer,false);});
test('actual accepted short liquidation, stale receipt, independent new base and missing native flows preserve',()=>{const x=input();a.equal(observeEntryProof({...x,liquidation:{symbol,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:50}}).defer,false);a.equal(observeEntryProof({...x,liquidation:{symbol,asOfMs:now,accepted:true,stage:'MONITORING'}}).defer,true);a.equal(observeEntryProof({...x,stream:{closedWindow:()=>[]}}).defer,false);a.equal(observeEntryProof({...x,operational:{...x.operational,asOfMs:now-1}}).defer,false);});
test('damaged macro E2 and paid E3 weak demand recorded but not blanket-vetoed',()=>{const x=input('E2');x.micro.independent=true;a.deepEqual(observeEntryProof(x).watches,['MACRO_LOWER_RANGE_LOST_E2_REBOUND']);a.equal(observeEntryProof(x).defer,false);const y=input('E3');y.prior.netUsd=1;y.prior.reason='STOP ESTRUTURAL SURF';a.deepEqual(observeEntryProof(y).watches,['PAID_WAVE_OLD_PROOF_DUAL_HTF_RESISTANCE']);a.equal(observeEntryProof(y).defer,false);});
test('gate only executes when qualified and enabled',()=>{const x=input(),r=()=>({signal:{entry:101,stop:98},radarEntry:{structureAudit:{entryDecision:{}},plan:{valid:true,stop:98}}});a.equal(applyEntryProof(r(),observeEntryProof(x)).signal,null);const y=r();a.equal(applyEntryProof(y,observeEntryProof({...x,enabled:false})).signal,y.signal);});

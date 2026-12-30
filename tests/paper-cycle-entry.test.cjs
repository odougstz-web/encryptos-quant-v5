'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeCycleEntry,applyCycleEntry,WAIT_MACRO,WAIT_RETURN}=require('../cloud-worker/paper-cycle-entry');
const {readDominantCycle,readMacroCycle}=require('../cloud-worker/paper-macro-cycle');
const sym='TESTUSDT',now=1800000000010,unit=60000;
const bars={};
const one={marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:sym,marketTf:'1m',marketOpenTimeMs:Math.floor(now/unit)*unit-unit,marketCloseTimeMs:Math.floor(now/unit)*unit-1,marketObservedAtMs:Math.floor(now/unit)*unit,open:100,high:101,low:99,close:100,volume:10,observedBuyQuote:6};
function fixture(){
 const frames=Object.fromEntries(Object.entries({'1h':[48,3600000,'STRUCTURE_UNRESOLVED'],'4h':[168,14400000,'POST_WAVE_REBOUND_UNRECLAIMED'],'1d':[48,86400000,'POST_WAVE_DECLINE']}).map(([k,[count,step,state]])=>[k,{complete:true,required:count,samples:count,lastClosedAt:Math.floor(now/step)*step,state}]));
 return {symbol:sym,setup:'E3',phase:'F2',now,price:100,stream:{closedWindow:(s,tf)=>tf==='1m'?[one]:[]},dominant:{symbol:sym,asOfMs:now,ready:true,frames},micro:{at:now,setup:'E3',independent:false,micro:{state:'SEM_CONFIRMACAO_1M',close:one.close,closeAt:one.marketCloseTimeMs+1},box:{state:'NO_CROSS',floor:95,ceiling:105}},previous:[]};
}
test('dual damaged dominant structure defers E3 only; E1/E2 remain untouched',()=>{
 const f=fixture();a.equal(observeCycleEntry(f).reason,WAIT_MACRO);
 for(const setup of ['E1','E2']){const x={...f,setup,micro:{...f.micro,setup}};a.equal(observeCycleEntry(x).defer,false);}
});
test('actual hourly recovery or accepted current box releases the route',()=>{
 for(const state of ['NEW_BASE_AFTER_FAILURE','RENEWED_EXPANSION','RANGE_UPPER_ACCEPTED','MATURE_PULLBACK_FLOOR_HELD']){
  const f=fixture();f.dominant.frames['1h'].state=state;a.equal(observeCycleEntry(f).defer,false);
 }
 const f=fixture();f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);
});
test('actual live price already outside frozen ceiling is not deferred by a stale macro label',()=>{
 const f=fixture();f.price=106;a.equal(observeCycleEntry(f).defer,false);
});
test('only full, fresh exact macro receipts can defer; warming and stale data fail open',()=>{
 for(const mutate of [f=>f.dominant.ready=false,f=>f.dominant.frames['1d'].samples=8,f=>f.dominant.frames['4h'].lastClosedAt-=14400000,f=>f.dominant.frames['1h'].state='UNAVAILABLE',f=>f.dominant.symbol='OTHERUSDT',f=>f.micro.micro.closeAt-=60000,f=>f.micro.box.state='WARMUP',f=>f.stream.closedWindow=()=>[]]){
  const f=fixture();mutate(f);a.equal(observeCycleEntry(f).defer,false);
 }
});
test('observed accepted short liquidation preserved; structural acceptance alone is not observed liquidation',()=>{
 const f=fixture();f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:10,accepted:true};a.equal(observeCycleEntry(f).defer,false);
 f.liquidation.nearShortUsd=0;a.equal(observeCycleEntry(f).reason,WAIT_MACRO);
});
test('returned box after canonical hard stop and proven old floor loss defers even if an isolated micro spring is labelled independent',()=>{
 const f=fixture();f.dominant=null;f.micro.independent=true;f.micro.box.state='RETURNED';f.previous=[{symbol:sym,positionId:'old',closedMs:now-120000,reason:'STOP LOSS'}];f.episode={symbol:sym,asOfMs:now,priorPositionId:'old',floor:{state:'ORIGINAL_FLOOR_LOST'}};
 a.equal(observeCycleEntry(f).reason,WAIT_RETURN);
 f.micro.micro.state='ACIMA_TETO_1M';a.equal(observeCycleEntry(f).defer,false);
 f.micro.micro.state='SEM_CONFIRMACAO_1M';f.episode.floor.state='HISTORY_GAP';a.equal(observeCycleEntry(f).defer,false);
 f.episode.floor.state='ORIGINAL_FLOOR_LOST';f.previous[0].reason='STOP 0x0 / ESCADA';a.equal(observeCycleEntry(f).defer,false);
});
test('two failed same boxes and E2 promoted to old E3 remain shadow only',()=>{
 const f=fixture();f.dominant=null;f.previous=[{symbol:sym,positionId:'a',closedMs:now-600000,reason:'STOP LOSS',mfeReceiptPct:.2,entryBox:{floor:94,ceiling:106}},{symbol:sym,positionId:'b',closedMs:now-1200000,reason:'STOP LOSS',mfeReceiptPct:.5,entryBox:{floor:96,ceiling:104}}];
 let r=observeCycleEntry(f);a.equal(r.defer,false);a.deepEqual(r.watches,['REPEATED_FAILED_SAME_BOX']);
 f.micro.box.state='ABOVE';f.phase='F5';f.legacyOriginal={bucket:'E2_PULLBACK',chosenEngine:{bucket:'E3_NEW_OPPORTUNITY'}};f.legacyReceipt={symbol:sym,decidedMs:now,ltbProof:{tf:'4h',breakMs:now-72*3600000}};
 r=observeCycleEntry(f);a.equal(r.defer,false);a.deepEqual(r.watches,['MATURE_PULLBACK_PROMOTED_TO_OLD_E3']);
});
test('flag off preserves plan; applying selective receipt only changes entry execution, never risk or exits',()=>{
 const f=fixture(),signal={entry:100,stop:95},r={signal,radarEntry:{plan:{valid:true,stop:95},structureAudit:{entryDecision:{}}}};
 a.equal(applyCycleEntry(r,observeCycleEntry({...f,enabled:false})).signal,signal);
 const x=applyCycleEntry(r,observeCycleEntry(f));a.equal(x.signal,null);a.equal(x.veto,WAIT_MACRO);a.equal(r.radarEntry.plan.stop,95);
});
function market(tf,prices){const step={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}[tf],end=Math.floor(now/step)*step;return prices.map((p,i)=>({marketSymbol:sym,marketTf:tf,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:end-(prices.length-i)*step,marketCloseTimeMs:end-(prices.length-i-1)*step-1,marketObservedAtMs:end-(prices.length-i-1)*step,open:p,close:p,high:p+.1,low:p-.1}));}
test('extended macro request is independent of old 48-row view; daily eight bars cannot indicate readiness',()=>{
 const history={'1h':market('1h',Array.from({length:48},(_,i)=>100+i%3)),'4h':market('4h',Array.from({length:168},(_,i)=>100+i%3)),'1d':market('1d',Array.from({length:48},(_,i)=>100+i%3))};
 let requests=[];const stream={closedWindow:(s,tf,n)=>{requests.push([tf,n]);return (history[tf]||[]).slice(-n)}};
 const x=readMacroCycle({stream,symbol:sym,now});a.equal(x.frames['4h'].samples,48);a.equal(x.dominant.frames['4h'].samples,168);a.equal(x.dominant.ready,true);a.ok(requests.some(r=>r[0]==='4h'&&r[1]===168));
 history['1d']=history['1d'].slice(-8);a.equal(readDominantCycle(stream,sym,now).ready,false);
});
function majorLines(f,frames){
 const step={'15m':900000,'1h':3600000,'4h':14400000};
 f.operational={symbol:sym,asOfMs:now,setup:f.setup,frames:Object.fromEntries(Object.entries(frames).map(([tf,touches])=>[tf,{state:'BELOW_ACTIVE_LINE',closedAt:Math.floor(now/step[tf])*step[tf],active:{touches,projected:110,breakMs:null}}]))};
 return f;
}
test('major decline across setup identities requires exact unresolved larger LTB, even if local box is accepted',()=>{
 for(const setup of ['E1','E2','E3']){
  const f=fixture();f.setup=setup;f.micro.setup=setup;f.micro.box.state='ABOVE';f.dominant.frames['4h'].state='POST_WAVE_DECLINE';
  majorLines(f,{'1h':3});
  a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_MAJOR_DECLINE_LTB');
  f.operational.frames['1h'].closedAt-=3600000;a.equal(observeCycleEntry(f).defer,false);
  majorLines(f,{'4h':6,'15m':3});a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_MAJOR_DECLINE_LTB');
  f.dominant.frames['1h'].state='MATURE_SWEEP_FLOOR_HELD';a.equal(observeCycleEntry(f).defer,false);
  f.dominant.frames['1h'].state='STRUCTURE_UNRESOLVED';f.operational.frames['15m'].state='MICRO_ABOVE_LINE';a.equal(observeCycleEntry(f).defer,false);
  majorLines(f,{'1h':4});f.liquidation={symbol:sym,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:50};a.equal(observeCycleEntry(f).defer,false);
 }
});
test('two canonical stops in overlapping boxes beneath both larger LTBs wait; actual reclaim unlocks',()=>{
 const f=fixture();f.setup='E1';f.micro.setup='E1';f.dominant=null;
 f.previous=[{symbol:sym,positionId:'old1',closedMs:now-120000,reason:'STOP LOSS',mfeReceiptPct:1.6,entryBox:{floor:94,ceiling:104}},
 {symbol:sym,positionId:'old2',closedMs:now-360000,reason:'STOP LOSS',mfeReceiptPct:.5,entryBox:{floor:97,ceiling:107}}];
 majorLines(f,{'15m':3,'1h':2});a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_REPEATED_BOX_LTB');
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);
 f.micro.box.state='NO_CROSS';f.operational.frames['1h'].state='MICRO_ABOVE_LINE';a.equal(observeCycleEntry(f).defer,false);
 majorLines(f,{'15m':3,'1h':2});f.previous[1].entryBox={floor:105,ceiling:115};a.equal(observeCycleEntry(f).defer,false);
 f.previous[1].entryBox={floor:97,ceiling:107};f.previous[1].mfeReceiptPct=7;a.equal(observeCycleEntry(f).defer,false);
});
test('paid wave has not ended merely because a local trail closed it; weak reload waits without fixed cooldown',()=>{
 const {WAIT_PAID}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture();f.dominant=null;f.price=100;one.observedBuyQuote=4.4;
 const first=Math.floor(now/unit)*unit-10*unit;
 const paid={symbol:sym,positionId:'paid',closedMs:first+10,reason:'STOP ESTRUTURAL SURF',exitTf:'15m',partialStage:2,netUsd:3,entry:90,initialStop:85,exit:97};
 const tape=Array.from({length:10},(_,i)=>({...one,marketOpenTimeMs:first+i*unit,marketCloseTimeMs:first+(i+1)*unit-1,marketObservedAtMs:first+(i+1)*unit}));
 f.stream.closedWindow=(s,tf,n)=>tf==='1m'?tape.slice(-n):[];
 f.previous=[paid];f.episode={symbol:sym,asOfMs:now,priorPositionId:'paid',state:'PRIOR_FLOOR_HELD_REVIEW_RUNNER'};
 try{
  for(const setup of ['E1','E2','E3']){f.setup=setup;f.micro.setup=setup;a.equal(observeCycleEntry(f).reason,WAIT_PAID);}
  // Same paid anchor survives a failed reload but not a developed new leg.
  const retry={symbol:sym,positionId:'retry',closedMs:now-3*unit,entry:99,mfeReceiptPct:.4,reason:'STOP LOSS'};
  f.previous=[retry,paid];f.episode.priorPositionId='retry';a.equal(observeCycleEntry(f).reason,WAIT_PAID);
  retry.mfeReceiptPct=3;a.equal(observeCycleEntry(f).defer,false);retry.mfeReceiptPct=.4;
  f.episode.state='FRESH_BASE_PROVEN';a.equal(observeCycleEntry(f).defer,false);f.episode.state='PRIOR_FLOOR_LOST_AWAIT_PROOF';
  f.micro.independent=true;a.equal(observeCycleEntry(f).defer,false);f.micro.independent=false;
  f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);f.micro.box.state='NO_CROSS';
  f.liquidation={symbol:sym,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:30};a.equal(observeCycleEntry(f).defer,false);f.liquidation=null;
  tape[3].low=84;a.equal(observeCycleEntry(f).defer,false);tape[3].low=99;
  tape[9].observedBuyQuote=6;a.equal(observeCycleEntry(f).defer,false);tape[9].observedBuyQuote=4.4;
  f.episode.asOfMs=now-unit;a.equal(observeCycleEntry(f).defer,false);f.episode.asOfMs=now;
  a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
  const r={signal:{entry:100,stop:95},radarEntry:{plan:{valid:true,stop:95},structureAudit:{entryDecision:{}}}};
  a.equal(applyCycleEntry(r,observeCycleEntry(f)).veto,WAIT_PAID);a.equal(r.radarEntry.plan.stop,95);
  tape.splice(4,1);a.equal(observeCycleEntry(f).defer,false);
 }finally{one.observedBuyQuote=6;}
});
test('E1 after a paid exit waits below a native prior high while the original floor is held, not on a new defended wave',()=>{
 const {WAIT_E1_PAID}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture();f.setup='E1';f.micro.setup='E1';f.dominant=null;
 const step=5*unit,end=Math.floor(now/step)*step,exit=end-2*step+10;
 const prior={symbol:sym,positionId:'paid',openedMs:end-8*step,closedMs:exit,reason:'STOP 0x0 / ESCADA',partialStage:1,netUsd:2,entry:90,initialStop:85,exit:98};
 const t=Array.from({length:8},(_,i)=>({...one,marketTf:'5m',marketOpenTimeMs:end-(8-i)*step,marketCloseTimeMs:end-(7-i)*step-1,marketObservedAtMs:end-(7-i)*step,high:i===3?110:102,low:95}));
 f.stream.closedWindow=(s,tf,n)=>tf==='1m'?[one]:tf==='5m'?t.slice(-n):[];
 f.previous=[prior];a.equal(observeCycleEntry(f).reason,WAIT_E1_PAID);
 f.micro.independent=true;a.equal(observeCycleEntry(f).defer,false);f.micro.independent=false;
 f.episode={symbol:sym,asOfMs:now,state:'FRESH_BASE_PROVEN'};a.equal(observeCycleEntry(f).defer,false);f.episode=null;
 f.price=111;a.equal(observeCycleEntry(f).defer,false);f.price=100;
 t[6].low=84;a.equal(observeCycleEntry(f).defer,false);t[6].low=95;
 f.setup='E2';f.micro.setup='E2';a.equal(observeCycleEntry(f).defer,false);f.setup='E1';f.micro.setup='E1';
 f.liquidation={symbol:sym,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:30};a.equal(observeCycleEntry(f).defer,false);f.liquidation=null;
 t.splice(6,1);a.equal(observeCycleEntry(f).defer,false);
});
test('failed E1 box waits for actual ceiling acceptance, not a micro spring label; distinct E2/E3 are preserved',()=>{
 const {WAIT_E1_STOP}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture();f.setup='E1';f.micro.setup='E1';f.dominant=null;f.micro.independent=true;
 f.previous=[{symbol:sym,positionId:'old',closedMs:now-2*unit,reason:'STOP LOSS',mfeReceiptPct:.5,entryBox:{floor:96,ceiling:104}}];
 a.equal(observeCycleEntry(f).reason,WAIT_E1_STOP);
 f.price=104.2;a.equal(observeCycleEntry(f).defer,false);f.price=100;
 f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);f.micro.box.state='NO_CROSS';
 f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';a.equal(observeCycleEntry(f).defer,false);f.micro.micro.state='SEM_CONFIRMACAO_1M';
 f.setup='E3';f.micro.setup='E3';a.equal(observeCycleEntry(f).defer,false);f.setup='E1';f.micro.setup='E1';
 f.previous[0].mfeReceiptPct=4;a.equal(observeCycleEntry(f).defer,false);
});
test('rejection after earlier independent E3 spring waits only below both fresh local lines',()=>{
 const f=fixture();f.dominant=null;f.micro.independent=true;f.micro.micro.state='DEVOLVEU_TESTE_1M';f.micro.micro.testAt=now-2*unit;
 const l=(tf)=>({id:'L'+tf,tf,touches:3,projected:102});
 f.ltbValidity={asOfMs:now,state:'VERIFIED_INDEPENDENT_RECOVERY',independentRecovery:{confirmedAt:now-4*unit},
 one:{lastCloseMs:Math.floor(now/unit)*unit,lastClose:100,activeLtb:l('1m')},
 five:{lastCloseMs:Math.floor(now/(5*unit))*5*unit,lastClose:100,activeLtb:l('5m')},obstruction:[l('1m'),l('5m')]};
 a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_E3_RECOVERY_REJECTED');
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 f.ltbValidity.obstruction.pop();a.equal(observeCycleEntry(f).defer,false);f.ltbValidity.obstruction.push(l('5m'));
 f.ltbValidity.independentRecovery.confirmedAt=now-unit;a.equal(observeCycleEntry(f).defer,false);f.ltbValidity.independentRecovery.confirmedAt=now-4*unit;
 f.episode={symbol:sym,asOfMs:now,evidence:{route:'STOP_NEW_DEFENDED_BASE'}};a.equal(observeCycleEntry(f).defer,false);f.episode=null;
 f.liquidation={symbol:sym,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:30};a.equal(observeCycleEntry(f).defer,false);
});
test('0x0 without partial does not permit a higher E2 while both macro LTBs remain active',()=>{
 const f=fixture();f.dominant=null;f.setup=f.micro.setup='E2';
 f.previous=[{symbol:sym,positionId:'p',closedMs:now-5*unit,reason:'STOP 0x0 / ESCADA',partialStage:0,netUsd:0,exit:98}];
 f.episode={symbol:sym,asOfMs:now,priorPositionId:'p',state:'PRIOR_FLOOR_HELD_REVIEW_RUNNER',floor:{state:'ORIGINAL_FLOOR_HELD_CLOSED'}};
 majorLines(f,{'1h':3,'4h':3});
 a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_E2_UNPAID_WAVE_ACCEPTANCE');
 f.episode.state='FRESH_BASE_PROVEN';a.equal(observeCycleEntry(f).defer,false);f.episode.state='PRIOR_FLOOR_HELD_REVIEW_RUNNER';
 f.operational.frames['4h'].state='RECENT_BREAK_DISPLAYED';a.equal(observeCycleEntry(f).defer,false);
});

test('canonical paid wave survives paid net-flat reload: MAGMA false root, VVV weak reload and locally defended E3 do not reset identity',()=>{
 const {WAIT_PAID}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture();f.dominant=null;
 const paid={symbol:sym,asOfMs:now,state:'PAID_WAVE_BELOW_LEADER',anchorPositionId:'root-paid',anchorClosedMs:now-30*unit,
   leader:120,anchorExit:97,initialStop:85,postExitMin:94,aboveExit:true};
 const flat={symbol:sym,positionId:'flat-paid',closedMs:now-10*unit,entry:98,exit:97.5,reason:'STOP 0x0 / ESCADA',partialStage:1,netUsd:-.01,mfeReceiptPct:5};
 const frames=(s,tf,n)=>{
  const ms={'1m':unit,'5m':5*unit,'1h':60*unit}[tf];if(!ms)return [];
  const end=Math.floor(now/ms)*ms;
  return Array.from({length:n},(_,i)=>({...one,marketSymbol:s,marketTf:tf,marketOpenTimeMs:end-(n-i)*ms,marketCloseTimeMs:end-(n-i-1)*ms-1,
    marketObservedAtMs:end-(n-i-1)*ms,observedBuyQuote:tf==='5m'?4.6:6}));
 };
 f.stream={closedWindow:frames};f.paidWave=paid;f.previous=[flat];
 f.episode={symbol:sym,asOfMs:now,priorPositionId:flat.positionId,state:'REPEAT_MICRO_REJECTION',evidence:{micro:'FALSE_BREAK'}};
 f.setup=f.micro.setup='E1';f.micro.box.state='ABOVE';f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';
 a.equal(observeCycleEntry(f).reason,WAIT_PAID);
 // AIOT: a genuine accepted 1m event, rather than a returned test.
 f.episode.evidence.micro='ACCEPTED';a.equal(observeCycleEntry(f).defer,false);
 f.episode.evidence.micro='FALSE_BREAK';
 // A real paid win or a different anchor must not be treated as fee-flat.
 for(const patch of [{netUsd:.01},{partialStage:0},{entry:101}]){
  a.equal(observeCycleEntry({...f,previous:[{...flat,...patch}]}).defer,false);
 }
 for(const patch of [{state:'ANCHOR_COVERAGE_UNCERTAIN'},{state:'NEW_LEG_EVIDENCE'},{asOfMs:now-1},{symbol:'OTHERUSDT'}])
  a.equal(observeCycleEntry({...f,paidWave:{...paid,...patch}}).defer,false);
 // Strong native relative expansion, not a blanket ban.
 const relative={closedWindow:(s,tf,n)=>frames(s,tf,n).map((b,i)=>tf==='1h'&&s===sym&&i===n-1?{...b,close:110,high:111}:b)};
 a.equal(observeCycleEntry({...f,stream:relative}).defer,false);
 // VVV: current reload after 0x0, weak three closed 5m, no box acceptance.
 f.setup=f.micro.setup='E3';f.micro.box.state='NO_CROSS';f.micro.micro.state='SEM_CONFIRMACAO_1M';
 flat.netUsd=0;a.equal(observeCycleEntry(f).reason,WAIT_PAID);
 f.micro.independent=true; a.equal(observeCycleEntry(f).defer,false);
 // MAGMA later E3: tiny failed attempt after a net-flat paid reload.
 const stop={symbol:sym,positionId:'hard-loss',closedMs:now-2*unit,reason:'STOP LOSS',mfeReceiptPct:.4,entry:110};
 f.previous=[stop,flat];f.episode={symbol:sym,asOfMs:now,priorPositionId:stop.positionId,state:'FRESH_BASE_PROVEN',evidence:{route:'STOP_NEW_DEFENDED_BASE'}};
 a.equal(observeCycleEntry(f).reason,WAIT_PAID);
 stop.mfeReceiptPct=2;a.equal(observeCycleEntry(f).defer,false);
 stop.mfeReceiptPct=.4;f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);
 f.micro.box.state='NO_CROSS';f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',accepted:true,nearShortUsd:100};
 a.equal(observeCycleEntry(f).defer,false);f.liquidation=null;
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 a.equal(observeCycleEntry({...f,stream:{closedWindow:(s,tf,n)=>tf==='1h'?[]:frames(s,tf,n)}}).defer,false);
});

test('failed reload of intact paid parent waits on exact closed evidence even below prior exit (MAGMA, VVV)',()=>{
 const {WAIT_PAID}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture();f.dominant=null;f.price=100;
 const make=(symbol,tf,n,prices)=>{
  const step=tf==='1m'?unit:3600000,end=Math.floor(now/step)*step;
  return Array.from({length:n},(_,i)=>{const p=prices[i];return {...one,marketSymbol:symbol,marketTf:tf,
    marketOpenTimeMs:end-(n-i)*step,marketCloseTimeMs:end-(n-i-1)*step-1,marketObservedAtMs:end-(n-i-1)*step,
    open:p,close:p,high:p+.5,low:p-.5,volume:10,observedBuyQuote:7};});
 };
 const minute=make(sym,'1m',5,[101,101,101,101,100]),own=make(sym,'1h',2,[100,101]),btc=make('BTCUSDT','1h',2,[100,100]);
 f.stream.closedWindow=(s,tf,n)=>(tf==='1m'?minute:s===sym?own:btc).slice(-n);
 f.paidWave={symbol:sym,asOfMs:now,state:'PAID_WAVE_BELOW_LEADER',anchorPositionId:'root',anchorClosedMs:now-8*unit,aboveExit:false,leader:120};
 const prior={symbol:sym,positionId:'failed',closedMs:now-2*unit,reason:'STOP LOSS',mfeReceiptPct:1.1,netUsd:-1,entry:110};
 f.previous=[prior];f.legacyReceipt={symbol:sym,setup:'E3',kind:'PAPER_LEGACY_V14_INTRABAR',decidedMs:now,eventId:'native'};
 for(const setup of ['E1','E2','E3']){
  f.setup=f.micro.setup=f.legacyReceipt.setup=setup;
  const r=observeCycleEntry(f);a.equal(r.reason,WAIT_PAID);a.equal(r.route,'FAILED_RELOAD_WITHOUT_NEW_ACCEPTANCE');
  a.equal(r.latestPositionId,'failed');a.equal(r.priorPositionId,'root');
  a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 }
 f.price=106; a.equal(observeCycleEntry(f).route,'FAILED_RELOAD_WITHOUT_NEW_ACCEPTANCE'); // quoted above, last close still below
 f.price=100;
 // Fresh accepted new wave, even if still under old leader (MAGMA).
 f.micro.independent=true;a.equal(observeCycleEntry(f).defer,false);f.micro.independent=false;
 f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);f.micro.box.state='NO_CROSS';
 f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';a.equal(observeCycleEntry(f).defer,false);f.micro.micro.state='SEM_CONFIRMACAO_1M';
 f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',accepted:true,nearShortUsd:100};a.equal(observeCycleEntry(f).defer,false);f.liquidation=null;
 f.micro.box.ceiling=100;a.equal(observeCycleEntry(f).defer,false);f.micro.box.ceiling=105;
 // Bullish flow alone did not prove price acceptance; 5% relative strength releases.
 own[1].close=106;own[1].high=107;a.equal(observeCycleEntry(f).defer,false);own[1].close=101;own[1].high=101.5;
 minute[0].marketObservedAtMs=now+1;a.equal(observeCycleEntry(f).defer,false);minute[0].marketObservedAtMs=minute[0].marketCloseTimeMs+1;
 own[0].marketOpenTimeMs-=3600000;a.equal(observeCycleEntry(f).defer,false);own[0].marketOpenTimeMs+=3600000;
 // FRAX: missing dated native decision is not a negative proof.
 for(const receipt of [null,{...f.legacyReceipt,decidedMs:now-1},{...f.legacyReceipt,symbol:'OTHERUSDT'},{...f.legacyReceipt,setup:'E2'},{...f.legacyReceipt,kind:'UNKNOWN'}])
  a.equal(observeCycleEntry({...f,legacyReceipt:receipt}).defer,false);
 for(const patch of [{state:'ANCHOR_INVALIDATED'},{state:'ANCHOR_COVERAGE_UNCERTAIN'},{state:'NEW_LEG_EVIDENCE'},{anchorClosedMs:now-unit},{asOfMs:now-1}])
  a.equal(observeCycleEntry({...f,paidWave:{...f.paidWave,...patch}}).defer,false);
 for(const patch of [{netUsd:0},{mfeReceiptPct:2},{reason:'STOP 0x0 / ESCADA'},{mfeReceiptPct:undefined}])
  a.equal(observeCycleEntry({...f,previous:[{...prior,...patch}]}).defer,false);
 const input={signal:{entry:100,stop:95},radarEntry:{plan:{valid:true,stop:95},structureAudit:{entryDecision:{}}}};
 const applied=applyCycleEntry(input,observeCycleEntry(f));a.equal(applied.signal,null);a.equal(applied.veto,WAIT_PAID);a.equal(input.radarEntry.plan.stop,95);
});

test('late expansion with weakening native positioning waits; real acceptance and missing data preserve existing routes',()=>{
 const {WAIT_CONTEXT}=require('../cloud-worker/paper-cycle-entry');
 const f=fixture(); f.dominant=null;
 const make=(symbol,tf,prices)=>{
  const step=tf==='1m'?unit:3600000,end=Math.floor(now/step)*step,n=prices.length;
  return prices.map((p,i)=>({...one,marketSymbol:symbol,marketTf:tf,marketOpenTimeMs:end-(n-i)*step,
     marketCloseTimeMs:end-(n-i-1)*step-1,marketObservedAtMs:end-(n-i-1)*step,open:p,close:p,high:p+1,low:p-1}));
 };
 const minutes=make(sym,'1m',[101,101,101,101,100]),own=make(sym,'1h',[90,...Array(21).fill(100),102,100]),btc=make('BTCUSDT','1h',[100,101]);
 f.stream.closedWindow=(s,tf,n)=>(tf==='1m'?minutes:s===sym?own:btc).slice(-n);
 f.micro.micro.close=100;
 const end=Math.floor((now-3600000)/3600000)*3600000;
 const hourly={symbol:sym,source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',asOfMs:now,end,points:[0,1,4,24].map((h,i)=>({at:end-h*3600000,oi:[90,95,100,105][i],lsr:[1.2,1.1,1,1][i]}))};
 f.liquidation={symbol:sym,asOfMs:now,positioning:{hourly}};
 for(const setup of ['E1','E2','E3']){
  f.setup=f.micro.setup=setup;a.equal(observeCycleEntry(f).reason,WAIT_CONTEXT);
 }
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 const preserves=[x=>x.micro.independent=true,x=>x.micro.box.state='ABOVE',x=>x.micro.micro.state='ACIMA_NIVEL_RECUPERADO',x=>x.liquidation.positioning.hourly.points[0].oi=110,x=>x.liquidation.positioning.hourly.points[0].lsr=.8,x=>x.liquidation.positioning.hourly.end+=3600000,x=>x.liquidation.positioning.hourly.source='EASSETS_OBSERVED_NOT_CONTRACT_UNITS',x=>x.liquidation.positioning.hourly.points.pop(),x=>{x.liquidation.stage='UPPER_SWEEP_OBSERVED_ACCEPTED';x.liquidation.accepted=true;x.liquidation.nearShortUsd=100;}];
 for(const mutate of preserves){const x={...structuredClone({...f,stream:undefined}),stream:f.stream};mutate(x);a.equal(observeCycleEntry(x).reason,null);}
 const input={signal:{entry:100,stop:95},radarEntry:{plan:{valid:true,stop:95},structureAudit:{entryDecision:{}}}};
 a.equal(applyCycleEntry(input,observeCycleEntry(f)).signal,null);a.equal(input.radarEntry.plan.stop,95);
});

test('late expansion uses existing structural clocks without positioning; accepted 4h reload releases',()=>{
 const {WAIT_CONTEXT}=require('../cloud-worker/paper-cycle-entry');const f=fixture();f.dominant=null;
 const bars=(symbol,tf,prices)=>{
  const step={'1m':unit,'1h':3600000,'4h':14400000}[tf],end=Math.floor(now/step)*step,n=prices.length;
  return prices.map((p,i)=>({...one,marketSymbol:symbol,marketTf:tf,marketOpenTimeMs:end-(n-i)*step,
    marketCloseTimeMs:end-(n-i-1)*step-1,marketObservedAtMs:end-(n-i-1)*step,open:p,close:p,high:p+1,low:p-1}));
 };
 const m=bars(sym,'1m',[...Array(60).fill(106),...Array(5).fill(100)]),h=bars(sym,'1h',[70,...Array(21).fill(100),102,100]),b=bars('BTCUSDT','1h',[100,101]);
 let four=bars(sym,'4h',Array(48).fill(100));
 f.stream.closedWindow=(s,tf,n)=>(tf==='1m'?m:tf==='4h'?four:s===sym?h:b).slice(-n);
 const result=observeCycleEntry(f);a.equal(result.reason,WAIT_CONTEXT);a.equal(result.route,'LATE_EXPANSION_WITHOUT_FRESH_ACCEPTANCE');
 four=bars(sym,'4h',[...Array(46).fill(100),105,106]);a.equal(observeCycleEntry(f).defer,false);
 four=[];a.equal(observeCycleEntry(f).defer,false);four=bars(sym,'4h',Array(48).fill(100));
 f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);f.micro.box.state='NO_CROSS';
 f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';a.equal(observeCycleEntry(f).defer,false);
});

test('rejected 15m breakout under its live LTB and selling pressure defers only without higher acceptance',()=>{
 const f=fixture();f.dominant=null;
 majorLines(f,{'15m':3});
 const make=(tf,values)=>{
  const step={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000}[tf],end=Math.floor(now/step)*step;
  return values.map((p,i)=>({...one,marketTf:tf,marketOpenTimeMs:end-(values.length-i)*step,
    marketCloseTimeMs:end-(values.length-i-1)*step-1,marketObservedAtMs:end-(values.length-i-1)*step,
    open:p,close:p,low:p-1,high:p+1,volume:10,observedBuyQuote:4}));
 };
 const five=make('5m',Array(48).fill(100));
 const quarter=make('15m',[...Array(46).fill(100),103,100]);
 const hour=make('1h',Array(48).fill(100));
 const four=make('4h',Array(48).fill(100));
 const rows={'1m':[one],'5m':five,'15m':quarter,'1h':hour,'4h':four};
 f.stream.closedWindow=(s,tf,n)=>(s===sym?rows[tf]||[]:[]).slice(-n);
 for(const setup of ['E1','E2','E3']){
   f.setup=f.micro.setup=f.operational.setup=setup;
   const r=observeCycleEntry(f);
   a.equal(r.reason,'PAPER_WAIT_EXPANSION_CONTEXT_RECLAIM');a.equal(r.state,'WAIT_FAILED_15M_RECLAIM');
 }
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 // A genuine higher-frame acceptance is not a failed root.
 rows['4h']=make('4h',[...Array(46).fill(100),105,106]);
 a.equal(observeCycleEntry(f).defer,false);rows['4h']=four;
 rows['1h']=make('1h',[...Array(46).fill(100),105,106]);
 a.equal(observeCycleEntry(f).defer,false);rows['1h']=hour;
 // Structural or flow recovery releases, rather than an arbitrary cooldown.
 rows['5m']=five.map(b=>({...b,observedBuyQuote:7}));
 a.equal(observeCycleEntry(f).defer,false);rows['5m']=five;
 rows['15m']=make('15m',Array(48).fill(100));
 a.equal(observeCycleEntry(f).defer,false);rows['15m']=quarter;
 f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);f.micro.box.state='NO_CROSS';
 f.operational.frames['15m'].active.projected=99;a.equal(observeCycleEntry(f).defer,false);
 f.operational.frames['15m'].active.projected=110;
 f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:50,accepted:true};
 a.equal(observeCycleEntry(f).defer,false);f.liquidation=null;
 // Missing, stale or inconsistent evidence is not a veto.
 rows['5m']=five.slice(0,46);a.equal(observeCycleEntry(f).defer,false);rows['5m']=five;
 rows['4h']=[];a.equal(observeCycleEntry(f).defer,false);rows['4h']=four;
 rows['5m']=five.map(b=>({...b,observedBuyQuote:11}));a.equal(observeCycleEntry(f).defer,false);
});

function retryFixture(){
 const f=fixture();f.dominant=null;
 const rows={'1m':[one],'5m':market('5m',Array(48).fill(100)),
   '15m':market('15m',Array(48).fill(100)),'1h':market('1h',[...Array(46).fill(100),104,100]),
   '4h':market('4h',Array(48).fill(100))};
 f.stream.closedWindow=(s,tf,n)=>(s===sym?rows[tf]||[]:[]).slice(-n);
 f.operational={symbol:sym,asOfMs:now,setup:f.setup,frames:{'5m':{state:'BELOW_ACTIVE_LINE',closedAt:Math.floor(now/300000)*300000,active:{touches:4,projected:110,breakMs:null}}}};
 const line={id:'fresh1',tf:'1m',touches:4,projected:103,breakMs:null};
 f.ltbValidity={asOfMs:now,state:'LOCAL_STRUCTURE_INVALIDATED',fiveLossRecent:true,fiveBaseIntact:false,failedAt:now-600000,
   one:{lastCloseMs:Math.floor(now/unit)*unit,lastClose:100,activeLtb:line},obstruction:[line]};
 f.previous=[{symbol:sym,positionId:'parent',closedMs:now-1200000,entry:95,exit:98,initialStop:90,reason:'STOP 0x0 / ESCADA',netUsd:0,partialStage:1,mfeReceiptPct:5}];
 return {f,rows};
}
test('protected reload with stale independent permission waits only when current native diagonals obstruct a lost support',()=>{
 const {f,rows}=retryFixture();f.micro.independent=true;
 a.equal(observeCycleEntry(f).state,'WAIT_RELOAD_ACTIVE_DIAGONALS');
 a.equal(observeCycleEntry({...f,enabled:false}).defer,false);
 // A previously independent route does not override a fresh recovery.
 f.ltbValidity.state='VERIFIED_INDEPENDENT_RECOVERY';a.equal(observeCycleEntry(f).defer,false);
 f.ltbValidity.state='LOCAL_STRUCTURE_INVALIDATED';f.ltbValidity.fiveLossRecent=false;a.equal(observeCycleEntry(f).defer,false);
 f.ltbValidity.fiveLossRecent=true;f.ltbValidity.fiveBaseIntact=true;a.equal(observeCycleEntry(f).defer,false);
 f.ltbValidity.fiveBaseIntact=false;f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);
 f.micro.box.state='NO_CROSS';f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';a.equal(observeCycleEntry(f).defer,false);
 f.micro.micro.state='SEM_CONFIRMACAO_1M';f.micro.independent=false;a.equal(observeCycleEntry(f).defer,false);
});
test('failed retry waits under both real diagonals with rejected 1h; new acceptance and missing frames release',()=>{
 const {f,rows}=retryFixture();f.previous[0].reason='STOP LOSS';f.previous[0].mfeReceiptPct=.2;f.previous[0].netUsd=-1;
 f.micro.independent=true;f.micro.micro.state='ACIMA_TETO_1M';
 a.equal(observeCycleEntry(f).state,'WAIT_RELOAD_ACTIVE_DIAGONALS');
 rows['1h']=market('1h',[...Array(46).fill(100),104,105]);a.equal(observeCycleEntry(f).defer,false);
 rows['1h']=market('1h',[...Array(46).fill(100),104,100]);f.ltbValidity.one.lastCloseMs-=unit;a.equal(observeCycleEntry(f).defer,false);
 f.ltbValidity.one.lastCloseMs+=unit;f.operational.frames['5m'].active.projected=99;a.equal(observeCycleEntry(f).defer,false);
 f.operational.frames['5m'].active.projected=110;rows['1h']=[];a.equal(observeCycleEntry(f).defer,false);
 rows['1h']=market('1h',[...Array(46).fill(100),104,100]);f.previous[0].mfeReceiptPct=3;a.equal(observeCycleEntry(f).defer,false);
});
test('intact root after protected exit cannot be a higher buy during simultaneous micro and macro rejection',()=>{
 const {f,rows}=retryFixture();f.setup=f.micro.setup=f.operational.setup='E2';f.micro.independent=false;
 f.episode={symbol:sym,asOfMs:now,priorPositionId:'parent',anchorPositionId:'parent',state:'REPEAT_MACRO_MICRO_REJECTION',floor:{state:'ORIGINAL_FLOOR_HELD_CLOSED'}};
 a.equal(observeCycleEntry(f).state,'WAIT_INTACT_ROOT_REJECTION');
 f.episode.floor.state='HISTORY_GAP';a.equal(observeCycleEntry(f).defer,false);
 f.episode.floor.state='ORIGINAL_FLOOR_HELD_CLOSED';f.episode.state='FRESH_BASE_PROVEN';a.equal(observeCycleEntry(f).defer,false);
 f.episode.state='REPEAT_MACRO_MICRO_REJECTION';rows['1h']=market('1h',[...Array(46).fill(100),104,105]);a.equal(observeCycleEntry(f).defer,false);
});
test('same paid parent and 1m spring wait only under active 5m line and rejected 1h',()=>{
 const {f,rows}=retryFixture();f.setup=f.micro.setup=f.operational.setup='E2';
 f.micro.independent=true;f.micro.micro.state='ACIMA_TETO_1M';f.previous[0].reason='STOP ESTRUTURAL SURF';f.previous[0].netUsd=2;
 f.paidWave={symbol:sym,asOfMs:now,state:'PAID_WAVE_BELOW_LEADER',anchorPositionId:'parent',aboveExit:true,leader:108};
 a.equal(observeCycleEntry(f).state,'WAIT_PAID_PARENT_HOUR_REJECTED');
 rows['4h']=market('4h',[...Array(46).fill(100),104,105]);a.equal(observeCycleEntry(f).defer,false);
 rows['4h']=market('4h',Array(48).fill(100));rows['5m']=market('5m',[...Array(46).fill(100),104,105]);a.equal(observeCycleEntry(f).defer,false);
 rows['5m']=market('5m',Array(48).fill(100));f.micro.box.state='ABOVE';a.equal(observeCycleEntry(f).defer,false);
 f.micro.box.state='NO_CROSS';f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:50,accepted:true};
 a.equal(observeCycleEntry(f).defer,false);
});
test('paid root with intact canonical floor and dual macro rejection waits for new proof, not local price alone',()=>{
 const f=fixture();f.setup='E2';f.micro.setup='E2';f.micro.box.state='ABOVE';f.micro.micro.state='ACIMA_NIVEL_RECUPERADO';f.dominant=null;
 f.previous=[{symbol:sym,positionId:'root',closedMs:now-3600000,reason:'STOP ESTRUTURAL SURF',entry:90,exit:98,initialStop:85,netUsd:2,partialStage:2}];
 f.paidWave={symbol:sym,asOfMs:now,state:'PAID_WAVE_BELOW_LEADER',anchorPositionId:'root',anchorClosedMs:now-3600000,aboveExit:true,leader:110};
 f.episode={symbol:sym,asOfMs:now,priorPositionId:'root',state:'PRIOR_FLOOR_HELD_REVIEW_RUNNER',floor:{state:'ORIGINAL_FLOOR_HELD_CLOSED'}};
 const h=market('1h',Array(20).fill(100)),four=market('4h',Array(20).fill(100)),d=market('1d',Array(20).fill(100));four.at(-1).high=103;Object.assign(d.at(-1),{open:98,high:98.1,low:97.9,close:98});
 f.stream.closedWindow=(s,tf)=>tf==='1m'?[one]:tf==='1h'?h:tf==='4h'?four:tf==='1d'?d:[];
 a.equal(observeCycleEntry(f).reason,'PAPER_WAIT_PAID_WAVE_RELOAD');
 f.episode.floor.state='ORIGINAL_FLOOR_LOST';a.equal(observeCycleEntry(f).defer,false);
 f.episode.floor.state='ORIGINAL_FLOOR_HELD_CLOSED';f.micro.independent=true;a.equal(observeCycleEntry(f).defer,false);
 f.micro.independent=false;f.liquidation={symbol:sym,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:50};a.equal(observeCycleEntry(f).defer,false);
});


test('paid tracking above prior leader awaits actual local range acceptance, preserves demand takeover',()=>{
 const fresh=()=>{const f=fixture();f.dominant=null;const a={...one,observedBuyQuote:6};
  const frames=Object.fromEntries(['5m','15m','1h','4h'].map(tf=>[tf,market(tf,Array(48).fill(100)).map(b=>({...b,volume:10,observedBuyQuote:6}))]));
  f.stream.closedWindow=(s,tf,n)=>tf==='1m'?[a]:(frames[tf]||[]).slice(-n);
  f.paidWave={symbol:sym,asOfMs:now,state:'PAID_WAVE_TRACKING',aboveExit:true,leader:99,anchorPositionId:'paid',rootPositionId:'paid'};
  return {f,frames,a};
 };
 let q=fresh();a.equal(observeCycleEntry(q.f).state,'WAIT_PAID_TRACKING_ACCEPTANCE');
 a.equal(observeCycleEntry({...q.f,enabled:false}).defer,false);
 q=fresh();q.frames['5m'].forEach(b=>b.observedBuyQuote=4);
 a.equal(observeCycleEntry(q.f).defer,false);q.a.observedBuyQuote=4;a.equal(observeCycleEntry(q.f).state,'WAIT_PAID_TRACKING_ACCEPTANCE');
 for(const tf of ['5m','15m','1h','4h']){
  q=fresh();const last=q.frames[tf].slice(-2);last.forEach((b,i)=>Object.assign(b,{open:104+i,close:104+i,high:104.1+i,low:103.9+i}));a.equal(observeCycleEntry(q.f).defer,false);
 }
 for(const mutate of [
   q=>q.f.paidWave.state='ANCHOR_INVALIDATED',q=>q.f.paidWave.state='NEW_LEG_EVIDENCE',
   q=>q.f.paidWave.leader=101,q=>q.f.paidWave.asOfMs--,q=>q.f.micro.independent=true,
   q=>q.f.episode={state:'FRESH_BASE_PROVEN'},q=>q.f.micro.box.state='ABOVE',
   q=>q.f.price=106,q=>q.f.micro.micro.state='ACIMA_NIVEL_RECUPERADO',
   q=>q.frames['5m'].pop(),q=>q.a.observedBuyQuote=undefined,
   q=>q.f.liquidation={symbol:sym,asOfMs:now,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',accepted:true,nearShortUsd:10}
 ]){q=fresh();mutate(q);a.equal(observeCycleEntry(q.f).defer,false);}
});

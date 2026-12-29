'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeEntryWindow:observe,applyEntryWindow:apply,WAIT_DAMAGE,WAIT_PAID}=require('../cloud-worker/paper-entry-window');
const now=1800000003100,symbol='TESTUSDT';
const one=Math.floor(now/60000)*60000,quarter=Math.floor(now/900000)*900000;
const frame=tf=>({state:'BELOW_ACTIVE_LINE',closedAt:Math.floor(now/(tf==='5m'?300000:900000))*(tf==='5m'?300000:900000),active:{id:tf,touches:7,projected:101}});
function input(){
 let bar={marketSymbol:symbol,marketTf:'1m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',
 marketOpenTimeMs:one-60000,marketCloseTimeMs:one-1,marketObservedAtMs:one,open:100,high:101,low:99,close:100,volume:1000,observedBuyQuote:359};
 return {symbol,setup:'E3',now,price:100,micro:{at:now,setup:'E3',independent:false,box:{state:'NO_CROSS'},micro:{state:'DEVOLVEU_TESTE_1M',closeAt:one}},
 macro:{symbol,asOfMs:now,frames:{'15m':{state:'RECLAIM_PENDING',lastClosedAt:quarter,leg:{failedAt:quarter-900000,defendedFloor:{price:99,confirmedAt:quarter-1800000}}}}},
 operational:{symbol,setup:'E3',asOfMs:now,frames:{'5m':frame('5m'),'15m':frame('15m')}},
 stream:{closedWindow:()=>[bar]}};
}
function paid(){const x=input();x.episode={symbol,asOfMs:now,priorClosedMs:now-900000,priorReason:'STOP ESTRUTURAL SURF',priorNetUsd:1.5,priorPartialStage:2,priorExit:99,priorPositionId:'PAPER_PAID',floor:{state:'ORIGINAL_FLOOR_HELD_CLOSED'}};x.legacyReceipt={symbol,decidedMs:now,ltbProof:{breakMs:now-3600000}};x.micro.micro.state='SEM_CONFIRMACAO_1M';x.stream.closedWindow()[0].observedBuyQuote=600;return x;}
test('RIVER-type reclaim pending with returned minute, sell demand and both unbroken lines waits',()=>a.equal(observe(input()).reason,WAIT_DAMAGE));
test('BTW-type returned range with weak demand under damaged 15m; GWEI local spring alone after true stop does not erase returned test',()=>{
 let x=input();x.micro.micro.state='SEM_CONFIRMACAO_1M';x.micro.box.state='RETURNED';x.operational.frames['15m'].state='MICRO_ABOVE_LINE';a.equal(observe(x).reason,WAIT_DAMAGE);
 x=input();x.micro.independent=true;x.micro.box.state='RETURNED';x.episode={symbol,asOfMs:now,priorClosedMs:now-300000,priorReason:'STOP LOSS',floor:{state:'ORIGINAL_FLOOR_LOST'}};a.equal(observe(x).reason,WAIT_DAMAGE);
 x.episode.state='FRESH_BASE_PROVEN';a.equal(observe(x).defer,false);
});
test('HOME and 4 style accepted larger diagonal despite a weak minute do not wait',()=>{
 let x=input();x.operational.frames['15m'].state='RECENT_BREAK_DISPLAYED';a.equal(observe(x).defer,false);
 x=input();x.micro.independent=true;a.equal(observe(x).defer,false);
});
test('IDOL-type paid exit, old proof and two overhead lines requires acceptance, not merely a green minute',()=>{
 const x=paid();a.equal(observe(x).reason,WAIT_PAID);
 for(const change of [y=>y.micro.micro.state='ACIMA_TETO_1M',y=>y.micro.box.state='ABOVE',y=>y.episode.state='FRESH_BASE_PROVEN',y=>y.legacyReceipt.ltbProof.breakMs=now-60000,y=>y.operational.frames['15m'].state='FRESH_MICRO_CROSS',y=>y.episode.priorPartialStage=0,y=>y.micro.independent=true]){
  const y=paid();change(y);a.equal(observe(y).defer,false);
 }
});
test('SKYAI-style fresh accepted micro and accepted liquidation remain eligible; E1/E2 unchanged',()=>{
 let x=input();x.micro.micro.state='ACIMA_TETO_1M';x.stream.closedWindow()[0].observedBuyQuote=710;a.equal(observe(x).defer,false);
 x=input();x.liquidation={symbol,asOfMs:now,accepted:true};a.equal(observe(x).defer,false);
 for(const s of ['E1','E2']){x=input();x.setup=s;a.equal(observe(x),null);}
});
test('unavailable, stale, or mismatched ctx never vetoes; flag disables actual deferral',()=>{
 for(const modify of [x=>x.macro.asOfMs--,x=>x.macro.frames['15m'].lastClosedAt-=900000,x=>x.micro.at--,x=>x.micro.micro.closeAt-=60000,x=>x.stream.closedWindow=()=>[],x=>x.stream.closedWindow()[0].marketObservedAtMs=now+1,x=>x.stream.closedWindow()[0].marketSymbol='OTHER',x=>x.enabled=false]){
  const x=input();modify(x);a.equal(observe(x).defer,false);
 }
});
test('apply preserves original stop/risk/size, earlier veto, and does not open or manage a position',()=>{
 const r=observe(input()),radarEntry={structureAudit:{entryDecision:{}},plan:{valid:true,entry:100,stop:98,leverage:15}};
 let res=apply({radarEntry,signal:{entry:100}},r);a.equal(res.veto,WAIT_DAMAGE);a.equal(res.signal,null);a.equal(res.radarEntry.plan.stop,98);a.equal(res.radarEntry.plan.leverage,15);a.equal(res.radarEntry.monitoringState,'ARMING');
 let other={radarEntry:{structureAudit:{entryDecision:{executionVeto:'EARLIER'}}},signal:null,veto:'EARLIER'};
 a.equal(apply(other,r).veto,'EARLIER');a.equal(other.radarEntry.structureAudit.entryDecision.executionVeto,'EARLIER');
});
test('a local 1m break does not certify the box while an old higher LTB and rejected hour contradict it',()=>{
 const x=input(),bar=x.stream.closedWindow()[0];
 x.price=103;x.micro.box={state:'NO_CROSS',ceiling:102,floor:95};
 x.micro.micro={state:'ACIMA_TETO_1M',close:100,closeAt:one,high:99.9};
 x.legacyReceipt={symbol,decidedMs:now,ltbProof:{tf:'4h',breakMs:now-2*3600000}};
 function tfBars(tf,mode){
  const step=tf==='1h'?3600000:14400000,end=Math.floor(now/step)*step;
  const rows=Array.from({length:20},(_,i)=>({...bar,marketTf:tf,marketOpenTimeMs:end-(20-i)*step,marketCloseTimeMs:end-(19-i)*step-1,marketObservedAtMs:end-(19-i)*step,open:100,high:101,low:99,close:100}));
  if(mode==='FALSE_BREAK')rows[19].high=103;
  if(mode==='DEFENDED_RETEST'){rows[18]={...rows[18],close:102,high:103};rows[19]={...rows[19],close:102,high:103};}
  return rows;
 }
 x.stream.closedWindow=(s,tf)=>tf==='1m'?[bar]:tf==='1h'?tfBars(tf,'FALSE_BREAK'):tf==='4h'?tfBars(tf,'RANGE'):[];
 let r=observe(x);a.equal(r.reason,WAIT_DAMAGE);a.equal(r.route,'MICRO_CEILING_IS_NOT_BOX_ACCEPTANCE');
 for(const fn of [y=>y.micro.independent=true,y=>y.micro.box.state='ABOVE',y=>y.legacyReceipt.ltbProof.breakMs=now-1,y=>y.liquidation={symbol,asOfMs:now,accepted:true},y=>y.stream.closedWindow=(s,tf)=>tf==='1m'?[bar]:tf==='1h'?tfBars(tf,'FALSE_BREAK'):tf==='4h'?tfBars(tf,'DEFENDED_RETEST'):[],y=>y.stream.closedWindow=(s,tf)=>tf==='1m'?[bar]:[]]){
  const y={...x,micro:{...x.micro,box:{...x.micro.box},micro:{...x.micro.micro}},legacyReceipt:{...x.legacyReceipt,ltbProof:{...x.legacyReceipt.ltbProof}},stream:{...x.stream}};fn(y);a.equal(observe(y).defer,false);
 }
});

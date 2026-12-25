const test=require('node:test'),assert=require('node:assert/strict');
const {observeOperationalReentry:observe,applyOperationalReentry:apply,WAIT,WAIT_MACRO}=require('../cloud-worker/paper-operational-reentry');
const now=1800000000000,symbol='HOMEUSDT';
const frame=tf=>({state:'BELOW_ACTIVE_LINE',closedAt:now,active:{id:tf,touches:4,projected:101}});
function input(){return {symbol,setup:'E3',now,price:100,operational:{symbol,setup:'E3',asOfMs:now,frames:{'5m':frame('5m'),'15m':frame('15m')},observedWyckoff:{'15m':'UTAD'}},micro:{at:now,independent:true,box:{state:'NO_CROSS'},micro:{state:'SEM_CONFIRMACAO_1M'}},episode:{symbol,asOfMs:now,priorReason:'STOP LOSS',priorClosedMs:now-600000,priorPositionId:'PAPER_FOO'},context:{asOfMs:now,structure:{'4h':'RANGE'}}};}
test('post-stop E3 under two proven diagonals awaits real acceptance even after local spring',()=>{
 const r=observe(input());assert.equal(r.defer,true);assert.equal(r.reason,WAIT);assert.equal(r.state,'WAIT_DUAL_STRUCTURE');
});
test('fresh accepted micro or box, one reclaimed diagonal, or missing data releases without cooldown',()=>{
 let x=input();x.operational.frames['5m'].state='FRESH_MICRO_CROSS';assert.equal(observe(x).defer,false);
 x=input();x.micro.micro.state='ACIMA_TETO_1M';assert.equal(observe(x).defer,false);
 x=input();x.micro.box.state='ABOVE';assert.equal(observe(x).defer,false);
 x=input();x.operational.frames['15m'].closedAt-=900000;assert.equal(observe(x).defer,false);
 x=input();x.operational.frames['15m'].active.touches=2;assert.equal(observe(x).defer,false);
 x=input();x.micro.at-=1;assert.equal(observe(x).defer,false);
 x=input();x.micro.micro.state='WARMUP';assert.equal(observe(x).defer,false);
});
test('RECALL first entry and E2/paid reloads, accepted liquidation and SOS are not global vetoes',()=>{
 let x=input();x.episode=null;assert.equal(observe(x).defer,false);
 x=input();x.episode.priorReason='STOP 0x0 / ESCADA';assert.equal(observe(x).defer,false);
 x=input();x.setup='E2';assert.equal(observe(x),null);
 x=input();x.liquidation={symbol,asOfMs:now,accepted:true};assert.equal(observe(x).defer,false);
 x=input();x.enabled=false;assert.equal(observe(x).defer,false);assert.equal(observe(x).mode,'SHADOW_ONLY');
});
test('tiny 1m ceiling recovery cannot erase actual 4h false break + 15m upper sweep under two diagonals',()=>{
 const x=input();x.micro.micro.state='ACIMA_TETO_1M';x.context.structure['4h']='FALSE_BREAK';
 assert.equal(observe(x).reason,WAIT_MACRO);
 x.operational.observedWyckoff['15m']='SOS';assert.equal(observe(x).defer,false);
 x.operational.observedWyckoff['15m']='UTAD';x.context.asOfMs-=1;assert.equal(observe(x).defer,false);
});
test('apply only arms new PAPER signal without altering sizing, existing veto or exits',()=>{
 const guard=observe(input()),radarEntry={structureAudit:{entryDecision:{}},plan:{valid:true,entry:100,stop:99},verdict:'QUALIFIED'};
 const result=apply({radarEntry,signal:{entry:100}},guard);
 assert.equal(result.signal,null);assert.equal(result.veto,WAIT);assert.equal(radarEntry.plan.stop,99);assert.equal(radarEntry.monitoringState,'ARMING');
 const other={radarEntry:{structureAudit:{entryDecision:{executionVeto:'EXISTING'}},vetoReason:'EXISTING'},signal:null,veto:'EXISTING'};
 assert.equal(apply(other,guard).veto,'EXISTING');assert.equal(other.radarEntry.structureAudit.entryDecision.executionVeto,'EXISTING');
});

test('operational 15m repair derives only aligned final same-contract 5m bars',()=>{
 const {frame}=require('../cloud-worker/paper-operational-structure');
 const candles=Array.from({length:90},(_,i)=>{
  const t=now-(90-i)*300000,p=120-i*.2+Math.sin(i)*.1;
  return {marketSymbol:symbol,marketTf:'5m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_RECORDER_WS',time:t/1000,marketOpenTimeMs:t,marketCloseTimeMs:t+299999,marketObservedAtMs:t+300000,open:p,high:p+.2,low:p-.3,close:p-.1};
 });
 const stream=x=>({closedWindow:(s,t)=>t==='5m'?x:[],availableClosedBars:(s,t)=>t==='5m'?x:[]});
 const good=frame({stream:stream(candles),symbol,tf:'15m',now,price:100,one:[]});
 assert.equal(good.samples,30);assert.equal(good.repairedFrom5m,30);
 const late=candles.map((b,i)=>i===89?{...b,marketObservedAtMs:now+1}:b);
 const bad=frame({stream:stream(late),symbol,tf:'15m',now,price:100,one:[]});
 assert.equal(bad.state,'UNAVAILABLE');
});

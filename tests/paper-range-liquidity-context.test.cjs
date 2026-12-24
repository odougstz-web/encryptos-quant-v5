'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {describeRangeLiquidityContext:describe}=require('../cloud-worker/paper-range-liquidity-context');
const {buildBatch,compareFrame}=require('../cloud-worker/timeline-native-archive');
const {recordSignalCandidate}=require('../cloud-worker/telegram-top3-notifier');
const fs=require('node:fs');
const symbol='SAMPLEUSDT',now=1800000000000,sourceBatchMs=now-1000,observedAt=now-500,previousBatchMs=sourceBatchMs-20000;
function fixture(){
 const raw={'range_level:5m':2,'oi_trend:5m':2,'lsr_trend:5m':-1,'exp_btc:5m':4,
   'trades_minute:1m':800};
 const old={...raw,'range_level:5m':5,'trades_minute:1m':500};
 const nativeFrame=tf=>compareFrame(buildBatch([[symbol,old]],tf,previousBatchMs,previousBatchMs+100),
   buildBatch([[symbol,raw]],tf,sourceBatchMs,observedAt),symbol);
 const timelineContext={mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs,observedAt,
   frames:{'1m':nativeFrame('1m'),'5m':nativeFrame('5m')}};
 const liquidity={ok:true,symbol,ts:now-100,bookAt:now-10000,refPrice:100,sources:['BINANCE_PERP'],
   topAskWalls:[
     {price:110,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']},
     {price:100.5,isFirm:true,isSpoofSuspect:true,exchanges:['BINANCE_PERP']},
     {price:101,isFirm:false,isSpoofSuspect:false,exchanges:['BINANCE_PERP']},
     {price:104,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']} ]};
 const receipt={kind:'PAPER_LEGACY_V14_INTRABAR',symbol,side:'LONG',tf:'5m',source:'DIRECT_USD_M_WEBSOCKET',
   setup:'E3',eventId:'paper_test_receipt',openMs:now-10000,observedMs:now-500,decidedMs:now,
   contextMs:sourceBatchMs,scheduledCloseMs:now+10000};
 return {symbol,side:'LONG',tf:'5m',now,nativeInputs:{asOfMs:sourceBatchMs},timelineContext,entry:100,stop:98,liquidity,receipt,
   decision:{approved:true,setup:'E3',eventId:receipt.eventId}};
}
test('only matched native range release and same-source activity, observed firm USD-M corridor, no execution permission',()=>{
 const x=fixture(),copy=structuredClone(x);
 const v=describe(x);
 assert.equal(v.mode,'OBSERVATION_ONLY');assert.equal(v.state,'RANGE_RELEASE_OBSERVED');
 assert.deepEqual(v.range,{current:2,previous:5,release:true,sourceBatchMs,previousBatchMs});
 assert.deepEqual(v.flow,{oiTrend:2,lsrTrend:-1,expBtc:4,tradesPerMinute1m:800,supports:true});
 assert.equal(v.activityTf,'1m');assert.equal(v.timing.status,'ORIGINAL_ROUTE_QUALIFIED');
 assert.equal(v.timing.eventId,x.receipt.eventId);assert.equal(v.corridor.status,'OBSERVED');
 assert.equal(v.corridor.wallPrice,104);assert.equal(v.corridor.bookAt,x.liquidity.bookAt);
 assert.equal(v.corridor.roomRR,1.79);assert.equal(v.corridor.reference,'PLAN_BEFORE_EXECUTION');
 assert.equal('approved' in v,false);assert.equal('score' in v,false);
 assert.deepEqual(x,copy);
});
test('single range value or noncausal previous gap cannot imply release',()=>{
 for(const patch of [{previousBatchMs:null,gapMs:null},{gapMs:0},{gapMs:120001},{previousBatchMs:sourceBatchMs+1,gapMs:-1}]){
   const x=fixture(),f=x.timelineContext.frames['5m'];Object.assign(f,patch);
   assert.equal(describe(x).range.release,null);
 }
 const x=fixture();x.timelineContext.frames['5m'].range=4;
 assert.equal(describe(x).state,'COMPRESSED_OBSERVED');
 assert.equal(describe(x).range.release,false);
});
test('timestamp alignment, freshness and exact minute activity never synthesize missing fields',()=>{
 for(const patch of [{sourceBatchMs:now+1},{observedAt:now+1},{sourceBatchMs:now-120001}]){
   const x=fixture();Object.assign(x.timelineContext,patch);
   const v=describe(x);assert.equal(v.state,'UNAVAILABLE');assert.equal(v.flow.supports,null);
 }
 const x=fixture();x.nativeInputs.asOfMs=sourceBatchMs-1;assert.equal(describe(x).state,'UNAVAILABLE');
 const y=fixture();delete y.timelineContext.frames['1m'];y.timelineContext.frames['5m'].trades=1000;
 assert.equal(describe(y).flow.tradesPerMinute1m,null);assert.equal(describe(y).flow.supports,null);
 const z=fixture();z.timelineContext.frames['5m'].observedAt=now+1;
 assert.equal(describe(z).range.current,null);
 const w=fixture();w.timelineContext.frames['1m'].trades=0;
 assert.equal(describe(w).flow.supports,false);
});
test('corridor unknown for stale, mixed/foreign contract, missing risk or absence of firm wall',()=>{
 for(const patch of [{symbol:'OTHERUSDT'},{bookAt:now-75001},{bookAt:now+1},
   {sources:['BINANCE_PERP','OTHER']},{sources:[]},
   {topAskWalls:[{price:104,isFirm:true,isSpoofSuspect:false,exchanges:['OTHER']}]},
   {topAskWalls:[{price:104,isFirm:false,exchanges:['BINANCE_PERP']}]}]){
   const x=fixture();Object.assign(x.liquidity,patch);
   const v=describe(x);assert.equal(v.corridor.status,'UNAVAILABLE');assert.equal(v.corridor.roomRR,undefined);
 }
 const x=fixture();x.stop=null;assert.equal(describe(x).corridor.status,'UNAVAILABLE');
});
test('without valid matching route receipt, release is not a breakout or order, including 451 coverage',()=>{
 for(const patch of [{receipt:null},{receipt:{...fixture().receipt,symbol:'OTHERUSDT'}},
   {receipt:{...fixture().receipt,observedMs:now+1}},{decision:{approved:false}},
   {decision:{approved:true,setup:'E1',eventId:'paper_test_receipt'}}]){
   const x={...fixture(),...patch};
   const v=describe(x);assert.equal(v.timing.status,'NO_MATCHING_ORIGINAL_RECEIPT');
   assert.equal(v.state,'RANGE_RELEASE_OBSERVED');
 }
 const v=describe({...fixture(),receipt:null,decision:null,entry:null,stop:null,liquidity:null});
 assert.equal(v.corridor.status,'UNAVAILABLE');
 assert.equal(v.timing.status,'NO_MATCHING_ORIGINAL_RECEIPT');
 const old={},enhanced={};
 const common={symbol,tf:'5m',strategyKey:'E3',verdict:'SKIPPED',stage:'DATA_UNAVAILABLE',reason:'USD_M_HTTP_451'};
 recordSignalCandidate(old,common);const result=recordSignalCandidate(enhanced,{...common,rangeLiquidityContext:v});
 assert.deepEqual(enhanced.signalDiagnostics.totals,old.signalDiagnostics.totals);
 assert.equal(result.entryJournal.ledgerConfirmed,false);
 assert.equal(result.entryJournal.reason,'USD_M_HTTP_451');
 assert.deepEqual(result.entryJournal.rangeLiquidityContext,v);
});
test('receipt stored only in observer/journal, not optimizer or risk gates',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 const audit=src.slice(src.indexOf('async function auditOriginalPaperCandidate'),src.indexOf('async function auditCandidateFull'));
 assert.ok(audit.indexOf('await evaluateOriginal')<audit.indexOf('audit.rangeLiquidityContext=describeRangeLiquidityContext'));
 assert.equal(audit.match(/describeRangeLiquidityContext\(/g)?.length,1);
 const state={};const v=describe(fixture());
 const e=recordSignalCandidate(state,{symbol,tf:'5m',strategyKey:'E3',verdict:'QUALIFIED',
   structureAudit:{rangeLiquidityContext:v,entryDecision:{approved:true},contextV1:{schema:'PAPER_CONTEXT_V1'}}});
 assert.deepEqual(e.entryJournal.rangeLiquidityContext,v);assert.equal(e.entryJournal.ledgerConfirmed,false);
 assert.deepEqual(e.entryJournal.contextV1,{schema:'PAPER_CONTEXT_V1'});
});
test('new context is displayed only while fresh, without suggesting an entry',()=>{
 const ui=require('../js/ui/desk-positions'),now=1800000000000,symbol='TESTUSDT';
 const range={mode:'OBSERVATION_ONLY',symbol,asOfMs:now-1000,range:{previous:5,current:1,release:true},flow:{supports:true},corridor:{status:'OBSERVED',roomRR:4.2}};
 const diagonal={mode:'SHADOW_ONLY',asOfMs:now-1000,state:'LTB_CONFIRMADA',ceiling:101};
 const radar={ts:now-1000,scannedQueue:[{symbol,structureAudit:{rangeLiquidityContext:range,diagonalShadow:diagonal}}]};
 const view=ui.workerSupplementalContext(radar,symbol,now);
 const html=ui.supplementalContextHtml(view,String);
 assert.match(html,/R5 → R1/);assert.match(html,/4\.20R/);assert.match(html,/não é gatilho/);
 assert.equal(ui.workerSupplementalContext(radar,symbol,now+121000),null);
 assert.equal(ui.supplementalContextHtml(null,String),'');
});

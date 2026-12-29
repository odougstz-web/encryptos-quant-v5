'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const worker=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
const frames=worker.slice(worker.indexOf('function projectPaperTick('),worker.indexOf('async function checkOpenVirtualSignals('));
const PaperExecution=require('../js/strategy/paper-execution');
const UnifiedPaperEngine=require('../js/strategy/unified-paper-engine');
const ledgerApi=require('../js/core/paper-account-ledger');
const clone=x=>JSON.parse(JSON.stringify(x));

for(const side of ['LONG','SHORT']) test(side+' exit frame: ACK lost, CAS, reload, genuine stop, and maxHold priority',async()=>{
 let doc, etag, ledger, failure, messages;
 const flip=(l,s)=>side==='LONG'?l:s;
 const create=()=>ledgerApi.createFirebaseLedger({dbUrl:'https://example.firebaseio.com',now:()=>1e6,fetchImpl:async(_,opt)=>{
  if(opt.method==='GET')return {ok:true,headers:{get:()=>String(etag)},json:async()=>clone(doc)};
  if(opt.headers['If-Match']!==String(etag))return {ok:false,status:412};
  if(failure==='ABORT')throw Error('timeout before write');
  doc=JSON.parse(opt.body);etag++;
  if(failure==='ACK_LOST')throw Error('timeout after write');
  return {ok:true};
 }});
 const context={UnifiedPaperEngine,TelegramDashboard:require("../cloud-worker/telegram-paper-dashboard"),esc:v=>String(v),log(){},getPaperLedger:()=>ledger,cloudPaperPositionId:(_,p)=>p.id,
   calcCombinedRoe:()=>({totalRoePct:0}),numScalar:(v,d)=>Number(v)||d,fmtPrice:v=>v,fmtSigned:v=>v,
   paperExitNotices:{enqueue:v=>messages.push(v)},
   closeCanonicalCloudPosition:async (sym,p,px,reason,cfg,st,options)=>ledger.closePosition(p.id,{
     exit:px,reason,netUsd:p.realizedUsd+PaperExecution.leg(p.side,p.entry,px,p.qtyOpen).netUsd,snapshot:p
   },options)};
 vm.runInNewContext(frames,context);
 async function setup(openedSec=60,eligible=true){
  doc=null;etag=0;failure='';messages=[];ledger=create();
  await ledger.initializeAccount({equityUsd:1000});
  const res=await ledger.reserveOpen({symbol:'SIMUSDT',side,source:'PAPER_CLOUD',idempotencyKey:'fixture',marginUsd:100,notionalUsd:1000});
  assert.equal(res.ok,true);
  const id=res.reservation.positionId;
  assert.equal((await ledger.commitOpen(res.reservation.reservationId,{id,symbol:'SIMUSDT',source:'PAPER_CLOUD',side,entry:100,stop:flip(98,102),
    beTriggerRoePct:10,beTriggerPrice:flip(101,99),leverage:10,liq1:flip(102,98),liq2:flip(104,96),target:flip(108,92),
    qtyInitial:10,qtyOpen:10,marginUsd:100,notionalInitial:1000,remWeight:1,openedSec,lastTickSec:90,surfPresetVersion:2,paperExitMaxHoldEligible:eligible})).ok,true);
  return id;
 }
 const fresh=id=>{const row=doc.positions[id];return clone({...row.snapshot,__paperExitSnapshotRevision:row.snapshotRevision??0});};
 const cfg={partialTakePct:25,maxHoldHours:1,notifyPartialBe:true,notifyClose:true};
 const run=(p,bars,now,coin={})=>context.checkPaperPosition(p.symbol,p,coin,null,null,cfg,{watching:{[p.symbol]:p}},bars,now);
 const first={time:120,low:flip(99,97.5),high:flip(102.5,101),close:flip(102.2,97.8)};
 const live={time:180,low:flip(101.9,97.4),high:flip(102.6,98.1),close:flip(102.4,97.6)};
 let id=await setup(),w=fresh(id);
 failure='ABORT';assert.equal(await run(w,[first,live],181),false);assert.equal(w.lastTickSec,90);assert.equal(w.qtyOpen,10);assert.equal(messages.length,0);assert.equal(doc.account.equityUsd,1000);
 failure='ACK_LOST';assert.equal(await run(w,[first,live],181),false);assert.equal(w.lastTickSec,90);assert.equal(messages.length,0);
 const equity=doc.account.equityUsd;assert.ok(equity>1000);assert.equal(doc.positions[id].snapshot.qtyOpen,7.5);assert.equal(doc.positions[id].snapshot.lastTickSec,179);assert.equal(doc.positions[id].snapshotRevision,1);
 failure='';
 assert.equal((await ledger.updatePosition(id,{...w,lastTickSec:181},{paperExit:{expectedSnapshotRevision:0}})).code,'PAPER_EXIT_STALE_SNAPSHOT');
 assert.equal((await ledger.updatePosition(id,{...w,lastTickSec:160},{paperExit:{expectedSnapshotRevision:1}})).code,'PAPER_EXIT_CURSOR_REGRESSION');
 assert.equal((await ledger.closePosition(id,{exit:100,snapshot:{...w,lastTickSec:181}},{paperExit:{expectedSnapshotRevision:0}})).code,'PAPER_EXIT_STALE_SNAPSHOT');
 ledger=create();await run(fresh(id),[first,live],201);
 assert.equal(doc.positions[id].status,'OPEN');assert.equal(doc.account.equityUsd,equity);assert.equal(messages.length,0);
 await run(fresh(id),[first,{...live,low:flip(99.5,97.4),high:flip(102.6,100.5)},{...live,time:240}],241);
 assert.equal(doc.positions[id].status,'CLOSED');assert.equal(doc.positions[id].closeRecord.reason,'STOP 0x0 / ESCADA');
 id=await setup(50);await run(fresh(id),[],4000,{price:100.01});assert.equal(doc.positions[id].status,'OPEN');
 await run(fresh(id),[{time:3990,close:100.01,marketSource:'BINANCE_SPOT'}],4000);assert.equal(doc.positions[id].status,'OPEN');
 await run(fresh(id),[{time:3990,close:100.01,marketSource:'BINANCE_USDM'}],4000);assert.match(doc.positions[id].closeRecord.reason,/TIMEOUT PAPER/);
 id=await setup(50,false);await run(fresh(id),[{time:3990,close:100.01,marketSource:'BINANCE_USDM'}],4000);assert.equal(doc.positions[id].status,'OPEN');
 id=await setup(50);await run(fresh(id),[{time:3990,close:flip(97,103),marketSource:'BINANCE_USDM'}],4000);assert.equal(doc.positions[id].closeRecord.reason,'STOP LOSS');
});

test('Worker emits an unchanged negative tick without overwriting the Ledger',()=>{
  const {projectPaperPositionMarks}=require('../cloud-worker/telegram-top3-notifier.js');
  const now=1797738000000;
  const position={id:'P1',symbol:'TESTUSDT',source:'PAPER_CLOUD',status:'OPEN',entry:100,side:'LONG'};
  const live={id:'P1',entry:100,side:'LONG',openedSec:now/1000-30,lastTickSec:now/1000-1,
    lastPrice:99.3,lastRoePct:-7.2,mfePct:0};
  const rows=projectPaperPositionMarks({TESTUSDT:live},{P1:position},now);
  assert.equal(rows[0].roePct,-7.2);
  assert.equal(rows[0].ts,now-1000);
  assert.deepEqual(projectPaperPositionMarks({TESTUSDT:{...live,lastTickSec:live.openedSec}},{P1:position},now),[]);
  assert.deepEqual(projectPaperPositionMarks({TESTUSDT:live},{P1:{...position,status:'CLOSED'}},now),[]);
  assert.deepEqual(projectPaperPositionMarks({TESTUSDT:live},{P1:position},now+120000),[]);
});

// A live quote can outrun a temporarily missing final candle. Replaying that
// recovered candle used to fail the Ledger cursor check before reaching live.
test('structural exit recovers a late final candle without replaying past fills, then enforces current stop',async()=>{
 const sym='PIEVERSEUSDT',start=1798564200000,end=start+60000,liveAt=end+37000;
 let now=liveAt,tape,prices=[],framesSaved=[];
 const w={symbol:sym,openedSec:start/1000-120,paperSurfOpenedAt:start-120000,
   entry:5,stop:4.688785250605,lastTickSec:1798564277,paperSurfQuoteAt:1798564277393,
   paperSurfClosedThrough:start,paperSurfStateAt:start-300000,
   paperSurfCoverage:{state:'HISTORY_GAP',unresolved:[{from:start,through:start}],observedRecoveryCount:0},
   partialStage:2,beLocked:true};
 const old={marketSymbol:sym,marketTf:'1m',marketSource:'BINANCE_USDM',marketOpenTimeMs:start,
   marketCloseTimeMs:end-1,marketObservedAtMs:end+25000,open:5,low:4,high:9,close:5};
 const quote=(price,at)=>({close:price,marketObservedAtMs:at});
 const check=vm.runInNewContext(worker.slice(worker.indexOf('async function checkStructuralPaperPosition('),worker.indexOf('async function checkOpenVirtualSignals('))+';checkStructuralPaperPosition',{
   Date:{now:()=>now},readStructuralExitTape:()=>tape,paperUsdmStream:{availableClosedBars:()=>tape.closed},
   fetchKlinesResilient:async()=>[],reconcileExitCoverage:require('../cloud-worker/paper-surf-gap').reconcileExitCoverage,
   projectPaperTick:(next,price)=>{prices.push(price);return {ok:true,changed:price<=next.stop,events:[],close:price<=next.stop?'STOP LOSS':null,price}},
   enforcePaperMaxHold:()=>{},require:()=>({observeSettledFunding:()=>null}),
   readSurfStructure:()=>[],surfMarketFeed:{snapshot:()=>({})},advanceLiquiditySurf:()=>null,proposeTrailDecision:()=>null,
   persistPaperStep:async(_,current,next,steps,cfg,st,cursor)=>{
     framesSaved.push({cursor,through:next.paperSurfClosedThrough,close:steps.at(-1).close,pending:next.ledgerSyncPending});
     if(cursor<=current.lastTickSec)return {ok:false};
     Object.assign(current,next,{lastTickSec:cursor,ledgerSyncPending:false});return {ok:true,closed:!!steps.at(-1).close};
   }
 });
 // With no newer quote, no same-cursor metadata write or retrospective trade.
 tape={closed:[old],live:quote(5,1798564277999)};
 assert.equal(await check(sym,w,{},null,null,{},{}),false);
 assert.deepEqual(prices,[]);assert.deepEqual(framesSaved,[]);
 // New verified quote advances the actual cursor and closes the coverage gap.
 tape={closed:[old],live:quote(5,liveAt)};
 assert.equal(await check(sym,w,{},null,null,{},{}),true);
 assert.deepEqual(prices,[5]);assert.equal(framesSaved.length,1);
 assert.equal(framesSaved[0].through,end);assert.equal(framesSaved[0].pending,true);
 assert.equal(w.paperSurfCoverage.state,'RECOVERED_OBSERVATION_ONLY');
 assert.equal(w.stop,4.688785250605);assert.equal(w.partialStage,2);
 // Same late bar cannot duplicate a fill; real fresh price respects stop.
 now+=10000;tape={closed:[old],live:quote(4.6,now)};
 assert.equal(await check(sym,w,{},null,null,{},{}),true);
 assert.deepEqual(prices,[5,4.6]);assert.equal(framesSaved.at(-1).close,'STOP LOSS');
});

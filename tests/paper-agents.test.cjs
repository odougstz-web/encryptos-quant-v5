'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createLearning,fit,assess,ROLES}=require('../cloud-worker/paper-agent-learning');
const {buildRows}=require('../cloud-worker/ml-paper-cohort');
const {REFERENCE_COMMIT}=require('../cloud-worker/legacy-v14-runtime');
const {capture,confirmed,breakout}=require('../cloud-worker/paper-agent-context');
const data=require('./fixtures/paper-sweep-skyai-20261220.json');
const symbol='SKYAIUSDT',tf='5m';
const time=t=>Date.parse('2026-12-20T'+t+'-03:00');
const stream={window(s,p){
  return (data[p]??[]).map(([start,end,open,high,low,close,trades])=>({
    time:start/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',
    marketSymbol:s,marketTf:p,marketOpenTimeMs:start,marketCloseTimeMs:end,
    marketObservedAtMs:end+1,open,high,low,close,observedTrades:trades
  }));
}};
test('SKYAI real tape: local reclaim, then 3 closes above a fixed prior ceiling',()=>{
  const get=t=>capture({symbol,now:time(t),stream,decision:{}});
  const early=get('05:56:40');
  assert.equal(early.sweep.stage,'RESUMED');
  assert.equal(early.sweep.macroAccepted,false);
  const c=get('06:03:32');
  assert.equal(c.route,'RECLAIM');
  assert.equal(c.sweep.hi,.07562);
  assert.equal(c.close,.07755);
  assert.equal(c.box.ceiling,.07599);
  assert.equal(c.box.count,3);
  assert.equal(c.box.crossMs,time('06:01:00'));
  assert.equal(c.buyShare,null);
  assert.equal(c.phase,null,'no volume in historical fixture');
});
test('late, incomplete and spot bars cannot supply the last close',()=>{
  const now=time('06:03:32');
  for(const patch of [{marketObservedAtMs:now+1},{marketSource:'BINANCE_SPOT'},{marketSymbol:'OTHERUSDT'}]){
    const rows=stream.window(symbol,'1m');
    Object.assign(rows.find(b=>b.marketOpenTimeMs===time('06:02:00')),patch);
    assert.deepEqual(confirmed(rows,symbol,'1m',now),[]);
  }
  const one=confirmed(stream.window(symbol,'1m'),symbol,'1m',now);
  const five=confirmed(stream.window(symbol,'5m'),symbol,'5m',now);
  one.at(-1).close=.075;
  assert.equal(breakout(one,five).state,'RETURNED');
  assert.equal(breakout(one.slice(-4),five).state,'WARMUP');
});
const base=time('00:00:00');
function position(i){
  const id='PAPER_'+i,open=base+300000*i,at=open+5000,setup='E3',price=.07;
  const kind='PAPER_LEGACY_V14_INTRABAR',eventId=[kind,symbol,tf,setup,open,at-10,price].join(':');
  const receipt={kind,version:1,referenceCommit:REFERENCE_COMMIT,symbol,side:'LONG',tf,setup,price,
    source:'DIRECT_USD_M_WEBSOCKET',openMs:open,observedMs:at-10,scheduledCloseMs:open+299999,
    decidedMs:at,contextMs:at-20,closed:false,eventId};
  const vec16=Array.from({length:16},(_,j)=>j===0?(i%2?1:-1):0);
  return {id,symbol,source:'PAPER_CLOUD',status:'CLOSED',
    snapshot:{legacyPaperReceipt:receipt,paperStructuralSurfVersion:1,initialStop:.069,
      mlEntryV3:{schema:'PAPER_V14_USDM_VEC16_V1',symbol,tf,setup,eventId,vec16,asOfMs:at}},
    closeRecord:{netUsd:i%2?7:-4,history:{id,symbol,side:'LONG',tf,strategyKey:setup,entry:price,
      openedSec:at/1000,closedAt:at+75000,reason:'STOP',mfePct:18,maePct:1,partialStage:i%3,
      targetTouched:i%5===0}}};
}
const book=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['PAPER_'+i,position(i)]));
const rows=b=>buildRows(b,0,{agents:true});
test('closed ledger only, full receipt and identity, no future labels, no duplicate candles',()=>{
  const b=book(8);
  b.PAPER_0.closeRecord.netUsd=0;
  b.PAPER_1.closeRecord.history.reason='manual';
  b.PAPER_2.snapshot.legacyPaperReceipt.observedMs--;
  b.PAPER_3.snapshot.mlEntryV3.vec16[0]=NaN;
  b.PAPER_4.status='OPEN';
  b.PAPER_5.source='PAPER_RADAR';
  b.PAPER_6.snapshot.mlEntryV3.asOfMs++;
  assert.deepEqual(rows(b).map(x=>x.id),['PAPER_0','PAPER_7']);
  const first=rows(b)[0];
  assert.deepEqual([first.profit,first.liq1,first.surf],[0,0,1]);
  const dup=structuredClone(b.PAPER_7);
  dup.id=dup.closeRecord.history.id='copy';
  b.copy=dup;
  assert.equal(rows(b).length,1);
  assert.equal(buildRows(b,0,{agents:true,asOfMs:first.closeMs-1}).length,0);
});
test('missing surf label is not a negative, excursion alone is not a surf',()=>{
  const b=book(4);
  delete b.PAPER_1.closeRecord.history.targetTouched;
  b.PAPER_2.closeRecord.history.reason='ALVO SURF MÁXIMO';
  assert.deepEqual(rows(b).map(x=>x.surf),[1,null,1,0]);
});
test('12 independent learners, bounded forward validation, idempotent replay and corrections',()=>{
  const learner=createLearning(), b=book(112),now=time('12:00:00');
  const first=learner.refresh(b,now);
  assert.equal(learner.refresh(b,now),first);
  assert.deepEqual(createLearning().refresh(b,now),first);
  const m=first.cohorts.E3_5m.metrics;
  assert.equal(m.profit.tested,60);
  assert.equal(m.profit.agents.length,12);
  assert.equal(m.profit.agents[2].status,'BETTER');
  assert.equal(m.profit.agents[0].status,'REVIEW');
  assert.notEqual(m.profit.yes,m.surf.yes);
  assert.deepEqual([...new Set(ROLES.flatMap(x=>x.indices))].sort((a,b)=>a-b),Array.from({length:16},(_,i)=>i));
  b.PAPER_111.closeRecord.netUsd=-1;
  assert.equal(learner.refresh(b,now).cohorts.E3_5m.metrics.profit.yes,55);
  const cold=assess(fit(rows(book(5))),rows(b)[0]);
  assert.ok(cold.every(a=>a.vote==='OBSERVE'&&!a.estimates.profit));
});
test('positions still open at forecast time cannot teach that forecast, including ties',()=>{
  const r=rows(book(50));
  for(const x of r)x.closeMs=r.at(-1).entryMs;
  const m=fit(r);
  assert.equal(m.metrics.profit.tested,0);
  assert.equal(m.metrics.profit.n,50);
});
test('agent observation never rewrites the trading inputs or the original plan',()=>{
  const learner=createLearning(),now=time('06:03:32');
  learner.refresh(book(65),now);
  const f={...position(80).snapshot.mlEntryV3,asOfMs:now};
  const radarEntry={ts:now,symbol,tf,strategyKey:'E3',plan:Object.freeze({stopDistPct:3}),score:99};
  const signal={mlEntryV3:f,mlProb:null,vec16:null,entry:.07782,stop:.075,score:99};
  learner.observe({signal,radarEntry},stream);
  assert.equal(signal.agents12.length,12);
  assert.equal(signal.mlEntryV3.context.box.count,3);
  assert.equal(signal.mlEntryV3.prediction.samples,65);
  assert.ok(signal.agents12[2].estimates.profit.p<.5);
  assert.equal(signal.mlProb,null);assert.equal(signal.vec16,null);
  assert.deepEqual([signal.entry,signal.stop,signal.score,radarEntry.score],[.07782,.075,99,99]);
});

test('fixed Surf preset 2 retains confirmed negatives alongside its targets only',()=>{
  const b=book(7);
  for(const p of Object.values(b)){
    delete p.snapshot.paperStructuralSurfVersion;
    p.snapshot.surfPresetVersion=2;
    p.snapshot.target=.08;
    p.closeRecord.history.reason='STOP LOSS';
    p.closeRecord.history.targetTouched=false;
  }
  b.PAPER_0.closeRecord.history.reason='ALVO SURF MÁXIMO';
  b.PAPER_1.closeRecord.history.reason='STOP 0x0 / ESCADA';
  delete b.PAPER_3.closeRecord.history.targetTouched;
  b.PAPER_4.closeRecord.history.reason='REALIZAÇÃO TOTAL';
  b.PAPER_5.snapshot.target=.065;
  b.PAPER_6.snapshot.surfPresetVersion=1;
  assert.deepEqual(rows(b).map(r=>r.surf),[1,0,0,null,null,null,null]);
});

test('an E3 with no Vec16 still records decision-time evidence, never assigns a route to another event',()=>{
  const {observeDecision}=require('../cloud-worker/paper-agent-context');
  const now=time('06:03:32');
  const position5=position(5), actual=position5.snapshot.legacyPaperReceipt;
  const tape={closedWindow:(...args)=>stream.window(...args).map(b=>({...b,volume:10*b.observedTrades,observedBuyQuote:5*b.observedTrades})),window:()=>assert.fail('must not need a live mark')};
  const signal={side:'LONG',strategyKey:'E3',mlEntryV3:null,entry:.07782,stop:.075,
    signalAudit:{structureAudit:{legacyReceipt:{...actual,decidedMs:now}}}};
  const radarEntry={ts:now,symbol,tf,strategyKey:'E3'};
  const first=observeDecision({signal,radarEntry},tape);
  assert.equal(first.route,'RECLAIM');
  assert.equal(first.close1mMs,time('06:03:00'));
  assert.equal(first.close5mMs,time('06:00:00'));
  assert.equal(first.level,.07562);
  assert.equal(signal.paperEntryContext.eventId,actual.eventId);
  assert.equal(signal.mlEntryV3,null);
  assert.equal(signal.stop,.075);
  signal.signalAudit.structureAudit.legacyReceipt.symbol='RIVERUSDT';
  delete signal.paperEntryContext;
  observeDecision({signal,radarEntry},tape);
  assert.equal(signal.paperEntryContext,undefined);
  for(const setup of ['E1','E2']){
    signal.strategyKey=setup;radarEntry.strategyKey=setup;
    signal.signalAudit.structureAudit.legacyReceipt={...actual,symbol,setup,decidedMs:now};
    const seen=observeDecision({signal,radarEntry},tape);
    assert.equal(signal.paperEntryContext.setup,setup);
    assert.equal(signal.paperEntryContext.eventId,actual.eventId);
    assert.equal(signal.paperEntryContext.route,seen.route);
    assert.equal(signal.stop,.075);
    delete signal.paperEntryContext;
    signal.signalAudit.structureAudit.legacyReceipt.setup='E3';
    observeDecision({signal,radarEntry},tape);
    assert.equal(signal.paperEntryContext,undefined);
  }
});

test('closed cohort prefers receipt-bound observations and separates warmup from pre-fix history',()=>{
  const b=book(3);
  for(const [i,route] of ['RECLAIM','WARMUP','DIRECT'].entries()){
    const {snapshot:s}=b['PAPER_'+i];
    s.paperEntryContext={mode:'OBSERVATION_ONLY',version:1,route,setup:'E3',tf,symbol,asOfMs:s.mlEntryV3.asOfMs,
      eventId:i===2?'different':s.mlEntryV3.eventId};
  }
  const g=createLearning().refresh(b,time('12:00:00')).cohorts.E3_5m;
  assert.deepEqual(Object.fromEntries(Object.entries(g.routes).map(([k,v])=>[k,v.n])),{RECLAIM:1,WARMUP:1,UNKNOWN:1});
});

test('E3 tactical context distinguishes holding a micro ceiling from giving back the test',()=>{
 const {microAcceptance}=require('../cloud-worker/paper-agent-context');
 const row=(i,low,high,close)=>({marketCloseTimeMs:1800000000000+i*60000-1,low,high,close});
 const a=[row(0,99,100,99.5),row(1,99,101,99.7),row(2,100,102,101),row(3,101,104,103),row(4,101,102,101.2)];
 assert.equal(microAcceptance([...a,row(5,101,106,105)],105.2).state,'ACIMA_TETO_1M');
 assert.equal(microAcceptance([...a,row(5,99,101,100)],100.2).state,'DEVOLVEU_TESTE_1M');
 assert.equal(microAcceptance([...a,row(5,99,101,100)],101.2).state,'SEM_CONFIRMACAO_1M');
 assert.equal(microAcceptance(a,100).state,'WARMUP');
});

test('phase capture includes final native macro frames and reports gaps, late receipts and wrong contracts',()=>{
  const now=time('06:03:32');
  const make=(tf,n)=>{
    const ms={'1h':3600000,'4h':14400000}[tf],end=Math.floor(now/ms)*ms;
    return Array.from({length:n},(_,i)=>{
      const start=end-(n-i)*ms;
      return {time:start/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',
        marketSymbol:symbol,marketTf:tf,marketOpenTimeMs:start,marketCloseTimeMs:start+ms-1,
        marketObservedAtMs:start+ms,open:100+i,low:99+i,high:102+i,close:101+i,volume:10000};
    });
  };
  const inspect=rows=>capture({symbol,now,decision:{},stream:{closedWindow:(s,tf)=>
    tf==='1h'?rows:tf==='4h'?make(tf,72):stream.window(s,tf)}});
  const bars=make('1h',96);
  const full=inspect(bars);
  assert.equal(full.phase,'F1');
  assert.ok(!full.phaseMissingTf.includes('1h')&&!full.phaseMissingTf.includes('4h'));
  for(const patch of [{marketObservedAtMs:now+1},{marketSymbol:'BTCUSDT'},{marketSource:'SPOT'},
    {marketTransport:'BINANCE_USDM_FINAL_5M_AGGREGATE'}]){
    const bad=inspect([...bars.slice(0,-1),{...bars.at(-1),...patch}]);
    assert.ok(bad.phaseMissingTf.includes('1h'));
    assert.equal(bad.phase,null);
  }
  assert.ok(inspect(bars.filter((_,i)=>i!==91)).phaseMissingTf.includes('1h'));
});

test('liquidation wave is an as-of entry feature only, old Vec16 remains intact, unknown context stays unknown',()=>{
 const b=book(3),p=b.PAPER_0.snapshot.mlEntryV3;
 const f={version:1,mode:'CONTEXT_ONLY',symbol,asOfMs:p.asOfMs,source:'USD_M_FORCE_ORDER_SAMPLE',coverage:[{minutes:5,coverageSec:300}],nearShortUsd:500,nearLongUsd:100,regions:[{level:.071}],accepted:true,positioning:{native:{oiDeltaPct:-1,lsrDeltaPct:-2}}};
 p.contextV1={schema:'PAPER_CONTEXT_V1',asOfMs:p.asOfMs,liquidationWave:f};
 const p1=b.PAPER_1.snapshot.mlEntryV3;
 p1.contextV1={schema:'PAPER_CONTEXT_V1',asOfMs:p1.asOfMs,liquidationWave:{...f,asOfMs:p1.asOfMs+1}};
 const out=rows(b);
 assert.deepEqual(out[0].context.liquidationWave,f);
 assert.equal(out[1].context?.liquidationWave,undefined);
 assert.equal(out[2].context?.liquidationWave,undefined);
 assert.equal(out[0].vec16.length,16);
 assert.equal(assess(fit(out),out[0]).every(x=>x.mode==='SHADOW_ONLY'),true);
});

test('macro phase accepts actual recorder and verified official archive evidence with provenance, never a future or wrong-contract aggregate',()=>{
 const now=time('06:03:32');
 const make=(tf,n)=>{const ms={'1h':3600000,'4h':14400000}[tf],end=Math.floor(now/ms)*ms;
  return Array.from({length:n},(_,i)=>{const t=end-(n-i)*ms;return {time:t/1000,marketSource:'BINANCE_USDM',
   marketTransport:i>=n-3?'BINANCE_USDM_RECORDER_WS':tf==='1h'?'BINANCE_USDM_PUBLIC_ARCHIVE_1H':'BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE',
   marketSymbol:symbol,marketTf:tf,marketOpenTimeMs:t,marketCloseTimeMs:t+ms-1,marketObservedAtMs:t+ms,
   open:100+i,low:99+i,high:102+i,close:101+i,volume:10000};});};
 const hour=make('1h',96),four=make('4h',72);
 const read=(a,b)=>capture({symbol,now,decision:{},stream:{closedWindow:(s,tf)=>tf==='1h'?a:tf==='4h'?b:stream.window(s,tf)}});
 const r=read(hour,four);assert.equal(r.phase,'F1');
 assert.equal(r.phaseMacroSources['1h'].sources.BINANCE_USDM_RECORDER_WS,3);
 assert.equal(r.phaseMacroSources['4h'].sources.BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE,69);
 assert.equal(r.phaseMacroSources['1h'].qualifies,true);
 const aligned=[...four.slice(0,-1),{...four.at(-1),marketTransport:'BINANCE_USDM_FINAL_ALIGNED_AGGREGATE'}];
 assert.equal(read(hour,aligned).phaseMacroSources['4h'].sources.BINANCE_USDM_FINAL_ALIGNED_AGGREGATE,1);
 for(const patch of [{marketObservedAtMs:now+1},{marketSymbol:'OTHERUSDT'},{marketTransport:'BINANCE_USDM_PUBLIC_ARCHIVE_1H'}]){
  assert.ok(read(hour,[...four.slice(0,-1),{...four.at(-1),...patch}]).phaseMissingTf.includes('4h'));
 }
});

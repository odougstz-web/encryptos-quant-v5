'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../js/strategy/shared-e123-decision.js');
const {sample,coin,end,clock}=require('./fixtures/paper-reclaim.cjs');
const worker=require('../cloud-worker/telegram-top3-notifier.js');
const panel=require('../js/ui/super-ensemble-panel.js');
global.EncryptosPhasesF1F6=require('../js/strategy/phases-f1-f6.js');
const control=require('../js/core/engine-control-config.js');

function receipt(setup,tf='5m',side='LONG',raw=coin(side),bars=sample(setup,tf,side)) {
  const symbol='TESTUSDT',bar=bars.at(-1),d=side==='LONG'?1:-1;
  const proof=P.buildPaperTriggerEvidence({candles:bars,tf,symbol,side,asOfSec:end+25,triggerOpenSec:bar.time});
  const inputs=P.readPaperInputs(raw,clock-1000);
  const args={symbol,side,tf,setup,proof,inputs,bar,routeApproved:true,nowMs:clock,
    minOiTrend:1.5,entry:bar.close-0.01*d,stop:proof.invalidation-0.1*d};
  const flowEvidence=P.paperFlowEvidence({...args,strategy:setup,reloadConfirmed:setup==='E2',minimum:1.15,macroCause:true});
  return {...args,flowEvidence};
}

for(const tf of ['5m','15m']) for(const side of ['LONG','SHORT']) for(const setup of ['E1','E2','E3']) {
  test(setup+' '+tf+' '+side+' keeps the defended structure through reservation',()=>{
    const a=receipt(setup,tf,side);
    assert.equal(a.proof.version,2);
    assert.equal(a.proof.setup,setup);
    const result=P.decidePaperEntry(a);
    assert.equal(result.approved,true,result.reason);
    assert.equal(result.data.emaTrend,(tf==='15m'?4:2)*(side==='LONG'?1:-1));
    assert.equal(result.data.oiTf,'5m');
    for(const previous of [{phase:false},{median:false},{trigger:false},{rejected:true},
      {phase:false,median:false,trigger:false,rejected:true}]){
      const decision=P.decidePaperEntry({...a,previous});
      assert.equal(decision.approved,true);
      assert.equal(decision.eventId,result.eventId);
    }
    for(const patch of [{stop:a.entry},{symbol:'OTHERUSDT'},{side:side==='LONG'?'SHORT':'LONG'},
      {tf:tf==='5m'?'15m':'5m'},{nowMs:clock+121000},{routeApproved:false},
      {proof:{...a.proof,breakoutCloseSec:end-1}},{bar:{...a.bar,marketObservedAtMs:end*1000-1}}]){
      assert.equal(P.decidePaperEntry({...a,...patch}).approved,false,JSON.stringify(patch));
    }
  });
}

test('missing native metrics cannot borrow another frame or a displayed zero',()=>{
  for(const k of ['ema_trend:15m','range_level:15m','exp_btc:15m','oi_trend:5m','trades_minute:1m']){
    for(const v of [null,undefined,'',false]){
      const a=receipt('E2','15m','LONG',{...coin(),[k]:v});
      assert.equal(P.decidePaperEntry(a).status,'DATA_UNAVAILABLE',k);
    }
  }
  const flat=receipt('E1','15m','LONG',{...coin(),'ema_trend:15m':0,'exp_btc:5m':-1});
  assert.equal(P.decidePaperEntry(flat).approved,true);
  assert.equal(P.decidePaperEntry(receipt('E2','5m','LONG',{...coin(),'oi_trend:5m':0})).approved,false);
});

test('range release needs direction and measured flow. A green bar alone cannot prove E3',()=>{
  const a=receipt('E3');
  const prev=P.readPaperInputs({...coin(),'range_level:5m':5},end*1000-500);
  assert.equal(P.observePaperRange(a.symbol,a.side,a.tf,prev,end*1000),null);
  const previousRange=P.observePaperRange(a.symbol,a.side,a.tf,a.inputs,clock);
  assert.equal(previousRange,5);
  assert.equal(P.observePaperRange(a.symbol,a.side,'15m',a.inputs,clock),null);
  assert.equal(P.decidePaperEntry({...a,previousRange}).data.rangeRelease,'CONFIRMED');
  const rows=sample('E3');
  rows.at(-1).observedBuyQuote=40;
  const weak=P.decidePaperEntry({...receipt('E3','5m','LONG',coin(),rows),previousRange});
  assert.equal(weak.approved,false);
  assert.equal(weak.data.rangeRelease,'UNCONFIRMED');
  for (const b of rows) Object.assign(b,{open:100,close:100,low:99.5,high:100.5});
  rows.at(-1).close=100.3;
  assert.equal(receipt('E3','5m','LONG',coin(),rows).proof.status,'WAIT');
});

test('E1 measured flow is evaluated once and E2 keeps the level even below the breakout high',()=>{
  const rows=sample('E1'); rows.at(-1).observedBuyQuote=50.5;
  const e1=P.decidePaperEntry(receipt('E1','5m','LONG',coin(),rows));
  assert.equal(e1.approved,true);
  assert.ok(e1.changed.includes('TAKER_1_04'));
  const e2=receipt('E2');
  assert.ok(e2.entry<101.6);
  assert.equal(P.decidePaperEntry({...e2,entry:e2.proof.entryAnchor}).approved,false);
  const bad=sample('E2'); bad[23].low=99;
  assert.notEqual(receipt('E2','5m','LONG',coin(),bad).proof.setup,'E2');
});
function data(name,tf){
 const step={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400}[tf];
 const anchor=Math.floor(end/step)*step;
 const setup=name.slice(0,2);
 const rows=sample(setup,tf,'LONG',name);
 const warm=Array.from({length:200},(_,i)=>({...rows[0],time:anchor-(225-i)*step}));
 const mark=rows.at(-1).close-0.01;
 const live={time:anchor,open:mark,close:mark,high:mark,low:mark,observedTrades:20,observedBuyQuote:50};
 return [...warm,...rows,live].map((b,i)=>[(anchor-(225-i)*step)*1000,b.open,b.high,b.low,b.close,1,(anchor-(224-i)*step)*1000-1,100,b.observedTrades,0.62,b.observedBuyQuote,0]);
}

test('Radar and Cloud consume the same closed USD-M event on both clocks with stable low LSR',async t=>{
  t.mock.method(Date,'now',()=>clock);
  t.mock.method(global,'fetch',async u=>{
    const q=new URL(u);
    return Response.json(q.pathname.endsWith('/klines') ?
      data(q.searchParams.get('symbol'),q.searchParams.get('interval')) : null);
  });
  for(const k of ['E1','E2','E3']) for(const tf of ['5m','15m']){
    const symbol=k+'TESTUSDT';
    const raw=coin();raw.__paperInputs=P.readPaperInputs(raw,clock-1000);
    const cfg=worker.mergeRuntimeConfig({botActive:true,paused:false,onlyBinanceAlpha:false,engineTf:tf,entryTf:tf,
      mtfEnabled:false,mlEnabled:false,minScoreLong:65,minOiTrend:1.5,minPhase:'F3',useLiquidityFilter:false,
      requireMedian20:true,stopMode:'STRUCTURAL'});
    global.EncryptosEngineControl={...control,getConfig:()=>({...cfg.engineControl,mtf:{enabled:false,entryTf:tf}})};
    const out=await worker.auditCandidateFull(symbol,raw,[],{label:'Lateral',bots:{}},worker.ensureMlModel({}),cfg,{preferredSide:'LONG'});
    assert.ok(out.signal,out.veto);
    const candidate={symbol,rawCoin:raw,price:101,oiEff:3,eb5:2,accum:P.extractMtfAccumulation(raw),
      hasSolidCause:true,bucket:'E1_WAVE_START',bucketState:'TRIGGERED',...P.extractHftMetrics(raw)};
    const radar=await panel.auditCoinAcross3Engines(candidate,tf,[]);
    assert.equal(radar.paperTrigger.eventId,out.signal.paperTrigger.eventId);
    assert.equal(radar.structureAudit.entryDecision.status,'QUALIFIED',radar.shieldVeto);
    assert.equal(radar.readyToEnter,true,radar.reason);
    assert.equal(out.signal.strategyKey,k);
  }
});

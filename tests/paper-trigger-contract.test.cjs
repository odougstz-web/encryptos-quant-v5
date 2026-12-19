'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../js/strategy/shared-e123-decision');
const {candles}=require('./fixtures/paper-trigger-fixture.cjs');
const mapping={E1:'E1_WAVE_START',E2:'E2_PULLBACK',E3:'E3_NEW_OPPORTUNITY'};
const end=1800000;
const base={symbol:'TESTUSDT',tf:'5m',asOfSec:end+25,triggerOpenSec:end-300};
const market=(setup,side,mutate)=>{const bars=candles({setup,side,end,symbol:base.symbol,tf:base.tf});mutate?.(bars);return bars;};
const build=(rows,side,opts)=>P.buildPaperTriggerEvidence({candles:rows,side,...base,...opts});
const context={oiEff:5,derivedEb:4,hftJump:2,closedTaker:1.5,hasSolidCause:true,accum:{maxRng:4,hasHtfAccum:true},bucketState:'TRIGGERED',requirePaperTrigger:true};
for(const side of ['LONG','SHORT']) for(const setup of ['E1','E2','E3']) test(setup+' '+side+': identical closed proof, immutable anchor, no fallback',()=>{
 const rows=market(setup,side), p=build(rows,side);
 assert.equal(p.status,'PASS',JSON.stringify(p));assert.equal(p.setup,setup);
 const live={...rows.at(-1),time:end,close:7,marketSymbol:'OTHERUSDT'};
 const older={...rows[0],time:rows[0].time-300};
 assert.deepEqual(build([older,...rows,live],side),p,'different history length/open candle cannot change same proof');
 assert.ok(p.anchorEndSec<=p.triggerOpenSec);
 if(setup==='E2')assert.ok(p.anchorEndSec<p.breakoutCloseSec&&p.breakoutCloseSec<=p.triggerOpenSec);
 if(setup==='E3')assert.ok(p.legEndSec<=p.anchorStartSec);
 const pass=P.lockPaperTrigger(p,mapping[setup]), other=setup==='E1'?'E3':'E1';
 const params={symbol:base.symbol,tf:base.tf,side,setup,entry:rows.at(-1).close,
   stop:p.invalidation+(side==='LONG'?-0.05:0.05),asOfSec:base.asOfSec};
 const receipt=P.validatePaperTrigger(pass,params);
 assert.equal(receipt.ok,true);assert.equal(receipt.key,['PAPER_SETUP',base.symbol,side,base.tf,end].join(':'));
 assert.equal(P.validatePaperTrigger({...pass,eventId:'forged'},params).ok,false);
 assert.equal(P.validatePaperTrigger(pass,{...params,setup:other}).ok,false);
 assert.equal(P.validatePaperTrigger(pass,{...params,symbol:'OTHERUSDT'}).ok,false);
 assert.equal(P.validatePaperTrigger(pass,{...params,side:side==='LONG'?'SHORT':'LONG'}).ok,false);
 assert.equal(P.validatePaperTrigger(pass,{...params,tf:'15m'}).ok,false);
 assert.equal(P.validatePaperTrigger(pass,{...params,asOfSec:end+300}).reason,'GATILHO_ESTRUTURAL_EXPIRADO');
 assert.equal(P.validatePaperTrigger(pass,{...params,stop:p.invalidation+(side==='LONG'?0.01:-0.01)}).reason,'STOP_DENTRO_DA_INVALIDACAO_DA_CAIXA');
 assert.equal(P.validatePaperTrigger(pass,{...params,entry:p.entryAnchor+(side==='LONG'?-0.01:0.01)}).ok,false);
 assert.equal(P.evaluateEngines({...context,side,oiEff:side==='SHORT'?-5:5,derivedEb:side==='SHORT'?-4:4,
   bucket:mapping[setup],paperTrigger:pass}).readyToEnter,true);
 const alternate=P.evaluateEngines({...context,side,bucket:mapping[other],releaseNow:true,reloadSignal:true,springOr2ndWave:true,
   liveContinuation:true,hadFirstShot:true,paperTrigger:P.lockPaperTrigger(p,mapping[other])});
 assert.equal(alternate.readyToEnter,false);assert.equal(alternate.winner.bucket,other);
});
test('E1 green/live, E2 deep sweep, E3 volume/line flags, wrong source or late fetched candle cannot qualify',()=>{
 const inside=market('E1','LONG',a=>Object.assign(a[24],{open:106.75,close:106.9,high:106.97,low:106.8}));
 assert.notEqual(build(inside,'LONG').status,'PASS');
 const localPending=market('E1','LONG');localPending.at(-1).time=end;
 assert.equal(build(localPending,'LONG').status,'INSUFFICIENT_DATA');
 const forged=market('E1','LONG',a=>a[19].marketSymbol='OTHERUSDT');
 assert.equal(build(forged,'LONG').status,'INSUFFICIENT_DATA');
 const gap=market('E3','LONG');gap.splice(18,1);
 assert.equal(build(gap,'LONG').status,'INSUFFICIENT_DATA');
 const deep=market('E2','LONG',a=>a[24].low=96);
 assert.notEqual(build(deep,'LONG').provenSetup,'E2');
 const retestRejected=market('E2','LONG',a=>Object.assign(a[22],{low:104.65,close:104.70}));
 assert.notEqual(build(retestRejected,'LONG').provenSetup,'E2');
 const badNewFloor=market('E3','LONG',a=>Object.assign(a[13],{low:105}));
 assert.notEqual(build(badNewFloor,'LONG').provenSetup,'E3');
 for(const setup of ['E1','E2','E3'])assert.equal(P.evaluateEngines({...context,bucket:mapping[setup],
  liveContinuation:true,releaseNow:true,reloadSignal:true,springOr2ndWave:true,hadFirstShot:true}).readyToEnter,false);
});
test('eligibility alone cannot promote ARMING; confirmed E2 gets its own context instead of E1 inheritance',()=>{
 const p=build(market('E2','LONG'),'LONG');
 assert.equal(P.resolvePaperTriggerBucket({bucket:'E1_WAVE_START',bucketState:'ARMING',evidence:p,accum:{hasHtfAccum:true}}),'E1_WAVE_START');
 assert.equal(P.resolvePaperTriggerBucket({bucket:'E1_WAVE_START',bucketState:'TRIGGERED',evidence:p,accum:{hasHtfAccum:true}}),'E2_PULLBACK');
 assert.equal(P.resolvePaperTriggerBucket({bucket:null,bucketState:null,evidence:p}),null);
});

test('compare by exact event, not scoreboard, symbol alone, or an alternate mold',()=>{
 const p=build(market('E2','LONG'),'LONG');
 assert.equal(P.samePaperTrigger(p,{...p}),true);
 assert.equal(P.samePaperTrigger(p,{...p,status:'WAIT'}),false);
 assert.equal(P.samePaperTrigger(p,{...p,tf:'15m'}),false);
 assert.equal(P.samePaperTrigger(p,{...p,setup:'E3'}),false);
 assert.equal(P.samePaperTrigger(p,{...p,eventId:p.eventId+'old'}),false);
});

'use strict';
const {test}=require('node:test');
const A=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {observePaperEntryComparison}=require('../js/strategy/paper-entry-shadow-telemetry.js');

const end=180000,symbol='OUSDT';
const row=(time,tf='5m',source='BINANCE_USDM')=>({
  time,open:100,high:101,low:99,close:100,marketSource:source,marketSymbol:symbol,marketTf:tf,
  marketCloseTimeMs:(time+(tf==='5m'?300:900))*1000-1,marketObservedAtMs:end*1000
});
function fixture(){
  return {symbol,side:'SHORT',tf:'5m',asOfSec:end,
    candles:Array.from({length:108},(_,i)=>row(end-(108-i)*300)),
    baseline:{triggerCloseSec:end,strategy:'E3',verdict:'VETOED',firstVeto:'fase_F2_abaixo_minimo_F3'},
    checks:{phase:false,flow:false,corridor:true,risk:true,macro:true,eligibility:true,sharedPhase:false}};
}
test('same-candle Cloud snapshot keeps the actual veto and never turns new structure into a signal',()=>{
  const v=fixture();
  const saved=JSON.stringify(v);Object.freeze(v.candles);Object.freeze(v.baseline);Object.freeze(v.checks);
  const q=observePaperEntryComparison(v);
  A.equal(q.mode,'SHADOW_ONLY');A.equal(q.marketAlignment,'CLOSED_USDM_MATCH');
  A.equal(q.current.verdict,'VETOED');A.equal(q.current.firstVeto,v.baseline.firstVeto);
  A.equal(q.current.gates.flow,'REJECT');A.equal(q.current.gates.risk,'PASS');
  A.equal(q.macroSource,'USD_M_FOLDED_5M');
  A.deepEqual(q.alternatives.map(x=>x.reason),['BASELINE_GUARD_REJECT_PHASE','BASELINE_GUARD_REJECT_PHASE']);
  for(const r of q.alternatives){
    A.equal(r.guards.flow,'UNKNOWN'); A.equal(r.guards.corridor,'UNKNOWN');A.ok(!('approved' in r));
  }
  A.ok(!('candles' in q));A.equal(saved,JSON.stringify(v));
});
test('wrong or unobserved source is not replaced by a synthesized foreign-market candle',()=>{
  const v=fixture();
  v.candles.at(-1).marketObservedAtMs=end*1000-1;
  const q=observePaperEntryComparison(v);
  A.equal(q.marketAlignment,'USD_M_CANDLE_NOT_OBSERVED');
  A.equal(q.current.firstVeto,v.baseline.firstVeto);
  A.equal(q.alternatives[0].status,'PENDING');
  v.candles=v.candles.map(b=>({...b,marketSource:'BINANCE_SPOT'}));
  A.equal(observePaperEntryComparison(v).macroSource,null);
});
test('closed native 15m is preferred; a missing 5m constituent is never made into a valid 15m candle',()=>{
  const v=fixture();
  v.native15m=Array.from({length:36},(_,i)=>row(end-(36-i)*900,'15m'));
  A.equal(observePaperEntryComparison(v).macroSource,'USD_M_NATIVE_15M');
  v.native15m=[];delete v.checks.sharedPhase;
  v.candles=v.candles.filter(b=>b.time!==end-27000+300);
  const q=observePaperEntryComparison(v);
  A.equal(q.alternatives.find(a=>a.strategy==='E3').reason,'E3_15M_CLOSED_WINDOW_GAP_OR_DUPLICATE');
});
test('stale decision clock cannot borrow a current gate; unsettled guard is unknown',()=>{
  const v=fixture();v.baseline.triggerCloseSec=end-300;
  const q=observePaperEntryComparison(v);
  A.equal(q.current.verdict,'UNMATCHED');A.equal(q.alternatives[0].guards.phase,'UNKNOWN');
});
test('worker attaches entry shadow after production veto and only to telemetry',()=>{
  const p=path.join(__dirname,'../cloud-worker/telegram-top3-notifier.js'),s=fs.readFileSync(p,'utf8');
  const i=s.indexOf('entryShadow = observePaperEntryComparison(');
  A.ok(i>s.indexOf("veto = 'plano_paper_invalido_ou_fora_do_limite'"));
  A.ok(i<s.indexOf('const radarEntry = {',i));
  A.equal(s.match(/entryShadow: candidate\.entryShadow \|\| null/g)?.length,1);
  A.doesNotMatch(s,/if\s*\([^)]*entryShadow|paperTrigger\s*:\s*entryShadow/);
});

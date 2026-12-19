const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readEntryTrends, evaluateReloadPhase } = require('../js/strategy/paper-reload-phase');
const { resolvePhaseGate } = require('../cloud-worker/telegram-top3-notifier');
const t = 1797691200000;
const fresh = readEntryTrends({'ema_trend:5m':4,'ema_trend:15m':2,'oi_trend:5m':1},t);
const e2 = { phase:resolvePhaseGate({highestPhase:2,minPhase:'F3'}), strategy:'E2',side:'LONG',tf:'15m',
  nowMs:t+2000,trends:fresh,proof:{status:'PASS',setup:'E2',side:'LONG',tf:'15m',triggerKind:'DEFENDED_RETEST',triggerCloseSec:t/1000},
  validStructure:true,effectiveTriggerApproved:true,reloadConfirmed:true,flowApproved:true,oiApproved:true,btcSupportsSide:true,riskApproved:true };
test('existing E2 at F2 can pass the ignition requirement, without any new LSR condition', () => {
  assert.equal(e2.phase.approved,false);
  const pass = evaluateReloadPhase(e2);
  assert.equal(pass.approved,true);
  assert.equal(pass.override,true);
  assert.equal(pass.emaTrend,2);
  assert.deepEqual(pass,evaluateReloadPhase({...e2,lsr:0.8,lsrTrend:0}));
});
test('other strategies, SHORT, strict F4 and unchanged already-approved phase', () => {
  for (const p of [{strategy:'E1'},{strategy:'E3'},{side:'SHORT'},{phase:{actual:'F1',required:'F3'}},{phase:{actual:'F2',required:'F4'}}]) {
    assert.equal(evaluateReloadPhase({...e2,...p}).approved,false);
  }
  assert.equal(evaluateReloadPhase({...e2,phase:{approved:true}}).override,false);
});
test('invalid box, unconfirmed reload, unmeasured flow, OI, BTC and risk each prevent the exception', () => {
  for (const key of ['validStructure','effectiveTriggerApproved','reloadConfirmed','flowApproved','oiApproved','btcSupportsSide','riskApproved']) {
    assert.equal(evaluateReloadPhase({...e2,[key]:false}).approved,false,key);
  }
  for (const proof of [{...e2.proof,tf:'5m'},{...e2.proof,status:'WAIT'},{...e2.proof,triggerCloseSec:t/1000+1},null]) {
    assert.equal(evaluateReloadPhase({...e2,proof}).approved,false);
  }
});
test('exact TF and measured OI: no aliases, stale snaps, or fake positive from the 4h OI', () => {
  const cases = [
    {nowMs:t-1},{nowMs:t+120001},{trends:null},
    {trends:readEntryTrends({'ema_trend:5m':6,em1h:6,'oi_trend:5m':3},t)},
    {trends:readEntryTrends({'ema_trend:15m':4,'oi_trend:5m':0,'oi_trend:4h':50},t)},
    {trends:readEntryTrends({'ema_trend:15m':-2,'oi_trend:5m':10},t)}
  ];
  for (const override of cases) assert.equal(evaluateReloadPhase({...e2,...override}).approved,false);
});

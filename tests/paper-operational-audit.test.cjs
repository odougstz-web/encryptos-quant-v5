'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createPaperNoticeQueue}=require('../cloud-worker/paper-notice-queue');
const {manualNativeQuote}=require('../cloud-worker/paper-manual-quote');
test('a blocked Telegram exit does not prevent the next canonical operation from enqueuing; failures are explicit',async()=>{
  let release;const calls=[];
  const q=createPaperNoticeQueue({send:async msg=>{calls.push(msg);if(msg==='A'){await new Promise(r=>release=r);return {uncertain:true};}return {ok:true,messageId:7};}});
  assert.equal(q.enqueue('A'),true);
  await new Promise(r=>setImmediate(r));assert.deepEqual(calls,['A']);
  assert.equal(q.enqueue('B'),true);assert.equal(q.status().pending,2);
  release();await q.flush();assert.deepEqual(calls,['A','B']);assert.equal(q.status().unknown,1);assert.equal(q.status().sent,1);
  assert.equal(q.status().pending,0);
});
test('queue capacity is explicit and uncertain transport is not automatically retried',async()=>{
 let release;const q=createPaperNoticeQueue({limit:1,send:async()=>{await new Promise(r=>release=r);throw Error('unknown');}});
 assert.equal(q.enqueue('first'),true);assert.equal(q.enqueue('overflow'),false);assert.equal(q.status().dropped,1);
 await new Promise(r=>setImmediate(r));assert.equal((await q.handoff(1)).pending,1);release();await q.flush();
 assert.equal(q.status().unknown,1);assert.equal(q.status().accepted,1);assert.equal(q.status().pending,0);
});
test('manual modern PAPER close requires live same-contract quote and rejects old, historical and synthetic marks',()=>{
 const now=1800000010000,open=Math.floor(now/60000)*60000;
 const native={marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:'SKYAIUSDT',marketTf:'1m',marketOpenTimeMs:open,marketCloseTimeMs:open+59999,marketObservedAtMs:now-1000,close:0.1};
 const from=row=>({window:()=>[row]});
 assert.deepEqual(manualNativeQuote(from(native),'SKYAIUSDT',now),{price:0.1,observedAt:now-1000});
 for(const patch of [{marketTransport:'BINANCE_USDM_RECORDER_WS'},{marketSymbol:'RIVERUSDT'},{marketObservedAtMs:now-15000},{marketObservedAtMs:now+1},{marketOpenTimeMs:open-60000},{close:0},{close:'0.1'}])
  assert.equal(manualNativeQuote(from({...native,...patch}),'SKYAIUSDT',now),null);
 assert.equal(manualNativeQuote(null,'SKYAIUSDT',now),null);
});
test('exit notification follows canonical Ledger and no Telegram await exists inside the modern persist path',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier'),'utf8');
 const part=src.slice(src.indexOf('async function persistPaperStep'),src.indexOf('function enforcePaperMaxHold'));
 assert.ok(part.indexOf('await getPaperLedger().updatePosition')<part.indexOf('paperExitNotices.enqueue('));
 assert.ok(part.indexOf('Object.assign(current, next)')<part.indexOf('paperExitNotices.enqueue('));
 assert.doesNotMatch(part,/await sendTelegramMessage/);
 assert.match(src,/paperExitNotices:paperExitNotices.status\(\)/);
 assert.match(src,/paperExitNotices.handoff\(\)/);
 const manual=src.slice(src.indexOf("if (cmd.action === 'CLOSE_ALL'"),src.indexOf('async function notifyTelegramOnStatusFlipIfNeeded'));
 assert.match(manual,/if\(!q\).*USD_M_FRESH_QUOTE_REQUIRED/);
 assert.match(manual,/if\(structural&&!q\).*USD_M_FRESH_QUOTE_REQUIRED/);
});
test('modern manual close stays pending on missing quote; CLOSE_ALL preflight never uses stale eAssets or entry fallback',async()=>{
 const vm=require('node:vm'),src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier'),'utf8');
 const code=src.slice(src.indexOf('async function processManualCommandIfAny'),src.indexOf('async function notifyTelegramOnStatusFlipIfNeeded'));
 const calls=[],now=1800000010000,open=Math.floor(now/60000)*60000;
 const bySymbol={AAAUSDT:{marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:'AAAUSDT',marketTf:'1m',marketOpenTimeMs:open,marketCloseTimeMs:open+59999,marketObservedAtMs:now-1000,close:1.2}};
 const ctx={manualNativeQuote,paperUsdmStream:{window:s=>bySymbol[s]?[bySymbol[s]]:[]},Date:{now:()=>now},PaperExecution:{structuralSurfEnabled:p=>p.modern===true},numScalar:(v,d)=>Number(v)||d,log(){},closeCanonicalCloudPosition:async(sym,w,exit)=>{calls.push([sym,exit]);return {ok:true};}};
 vm.runInNewContext(code,ctx);
 const state={watching:{AAAUSDT:{modern:true,entry:1},BBBUSDT:{modern:true,entry:2}}};
 const coins={AAAUSDT:{price:99},BBBUSDT:{price:99}};
 assert.equal(await ctx.processManualCommandIfAny({manualCommand:{id:'a',action:'CLOSE_ALL'}},coins,state),false);
 assert.deepEqual(calls,[]);assert.equal(state.lastCommandId,undefined);
 assert.equal(await ctx.processManualCommandIfAny({manualCommand:{id:'b',action:'CLOSE_SYM',symbol:'BBBUSDT'}},coins,state),false);
 assert.deepEqual(calls,[]);assert.equal(state.lastCommandId,undefined);
 assert.equal(await ctx.processManualCommandIfAny({manualCommand:{id:'c',action:'CLOSE_SYM',symbol:'AAAUSDT'}},coins,state),true);
 assert.deepEqual(calls,[['AAAUSDT',1.2]]);assert.equal(state.lastCommandId,'c');
});

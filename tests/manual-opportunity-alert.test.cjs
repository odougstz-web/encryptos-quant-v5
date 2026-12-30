'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {selectManualCandidate,projectManualAlert,createManualOpportunityWatcher}=require('../cloud-worker/manual-opportunity-alert');
const t=1798655461000,symbol='ENJUSDT';
const original=()=>({veto:null,signal:{symbol,strategyKey:'E3',side:'LONG',tf:'5m',entry:.01608,stop:.015683639538,liq1:.016777933,liq2:.0172,target:.017903258,score:92,oiEff:.753,lsrVal:2.0731,trMin1:1222},
 radarEntry:{structureAudit:{legacyReceipt:{symbol,closed:false,openMs:Math.floor(t/300000)*300000,decidedMs:t,eventId:'receipt1'}}}});
const quote=()=>({marketSymbol:symbol,marketSource:'BINANCE_USDM',marketOpenTimeMs:Math.floor(t/300000)*300000,marketObservedAtMs:t,close:.01608});
test('manual discovery excludes evaluated candidates and old open positions',()=>{
 const top5Seed=[{symbol:'AAAUSDT',bucketState:'TRIGGERED'},{symbol:'BBBUSDT',bucketState:'TRIGGERED'},{symbol:'CCCUSDT',bucketState:'ARMING'},{symbol,bucketState:'TRIGGERED'}];
 assert.equal(selectManualCandidate({funnel:{top5Seed},excluded:new Set(['AAAUSDT']),watching:{BBBUSDT:{}}}).symbol,symbol);
 assert.equal(selectManualCandidate({funnel:{top5Seed},excluded:new Set(top5Seed.map(x=>x.symbol)),watching:{}}),null);
});
test('original replay approval can be projected but veto, stale, chasing and invalid data cannot',()=>{
 const base={symbol,result:original(),now:t+2,quote:quote(),alpha:false};
 assert.equal(projectManualAlert(base).entry,.01608);
 assert.equal(projectManualAlert({...base,result:{...original(),veto:'PAPER_WAIT_NEW_BASE'}}),null);
 assert.equal(projectManualAlert({...base,now:t+21000}),null);
 assert.equal(projectManualAlert({...base,quote:{...quote(),close:.0165}}),null);
 assert.equal(projectManualAlert({...base,quote:{...quote(),close:.0155}}),null);
 assert.equal(projectManualAlert({...base,quote:{...quote(),marketSource:'BINANCE_SPOT'}}),null);
 assert.equal(projectManualAlert({...base,quote:{...quote(),marketOpenTimeMs:t+300000}}),null);
});
test('asynchronous watcher claims before send and never duplicates even with unknown delivery',async()=>{
 let sent=0,calls=0,claimed=false,events=[],now=t+1;
 const w=createManualOpportunityWatcher({clock:()=>now,audit:async()=>{calls++;return original()},readQuote:quote,
  claim:async()=>{events.push('claim');if(claimed)return false;claimed=true;return true},send:async text=>{events.push('send');sent++;assert.match(text,/OPORTUNIDADE MANUAL/);assert.match(text,/nenhuma ordem real enviada/);assert.match(text,/fora do Alpha/);return {ok:false,uncertain:true}},site:'https://example.com'});
 assert.equal(w.offer({candidate:{symbol},alpha:false}),true);assert.equal(w.offer({candidate:{symbol}}),false);await w.handoff();
 assert.equal(w.status().last.status,'UNKNOWN');
 assert.equal(w.offer({candidate:{symbol}}),true);await w.handoff();
 assert.deepEqual(events,['claim','send','claim']);assert.equal(sent,1);assert.equal(calls,2);
});
test('freshness rechecked after persistent claim: no late Telegram notification',async()=>{
 let sends=0,now=t+1;
 const w=createManualOpportunityWatcher({clock:()=>now,audit:async()=>original(),readQuote:quote,claim:async()=>{now=t+30000;return true},send:async()=>{sends++;},site:'https://example.com'});
 w.offer({candidate:{symbol}});await w.handoff();assert.equal(sends,0);
});
test('manual route only uses read-only audit after canonical state save; no execution entrypoint',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 const i=src.indexOf('// Manual notification discovery');
 assert.ok(i>src.indexOf("await fbReq('desk_live_radar','PUT',radarPublication"));
 assert.ok(i>src.indexOf("await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave"));
 const route=src.slice(i,src.indexOf('async function main()',i));
 assert.match(route,/onlyBinanceAlpha:false/);assert.match(route,/manualOpportunityRuntime/);assert.doesNotMatch(route,/openPaperPosition|reservePosition|recordTelegramDelivery/);
 assert.match(src,/TELEGRAM_EXPLICIT_CHAT_ID&&process.env.PAPER_MANUAL_OPPORTUNITY_ALERTS/);
});

test('batch alerts Alpha canonical approval and independent non-Alpha without re-audit or duplicate',async()=>{
 let audited=[],sent=[],claimed=new Set();
 const other='ALPHAUSDT';
 const resultFor=sym=>{const r=original();r.signal.symbol=sym;r.radarEntry.structureAudit.legacyReceipt.symbol=sym;return r};
 const w=createManualOpportunityWatcher({clock:()=>t+1,audit:async job=>{audited.push(job.symbol);return resultFor(job.symbol)},
 readQuote:sym=>({...quote(),marketSymbol:sym}),claim:async sym=>{if(claimed.has(sym))return false;claimed.add(sym);return true},
 send:async text=>{sent.push(text);return {ok:true,messageId:sent.length}},site:'https://example.com'});
 assert.equal(w.offerBatch([{candidate:{symbol:other},alpha:true,paperOpened:true,approvedResult:resultFor(other)},{candidate:{symbol},alpha:false}]),true);
 await w.handoff();
 assert.deepEqual(audited,[symbol]);assert.equal(sent.length,2);
 assert.match(sent[0],/Alpha/);assert.match(sent[0],/Entrada PAPER confirmada/);assert.match(sent[1],/fora do Alpha PAPER/);
 assert.equal(w.status().alphaSent,1);assert.equal(w.status().nonAlphaSent,1);assert.equal(w.status().scope,'ALL_PANEL');
});
test('canonical approval captured only after structural verification or newly committed PAPER position',()=>{
 const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier.js'),'utf8');
 assert.match(src,/finalTrigger.ok&&!cfg.paused&&!tgState.watching\[sym\]\)\s*captureManualApproval\(sym,res,false\)/);
 assert.match(src,/signalsSent\+\+;\s*captureManualApproval\(sym,res,true\)/);
 assert.match(src,/const excluded=new Set\(manualAudited\)/);
 assert.match(src,/manualOpportunityWatcher.offerBatch\(jobs\)/);
 assert.doesNotMatch(src,/const excluded=new Set\(paperRows.map/);
});

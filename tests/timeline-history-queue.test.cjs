const {test}=require('node:test'),a=require('node:assert/strict');
const {createHistoryQueue,rankSymbols,packHistory,readHistory,summarize,mergeRows}=require('../cloud-worker/timeline-history-queue');
const {keyFrom}=require('../cloud-worker/timeline-native-archive');
const S=1800000000000,secret='test-private-timeline-key-32-chars',key=keyFrom(secret);
const syms=Array.from({length:35},(_,i)=>'C'+i+'USDT');
const row=(label,observedAt,ema='NEGATIVE')=>({label,observedAt,price:1,ema});
test('priority queue is exactly original eligible Top5 then Top10 then remaining native Top35',()=>{
 const top10=[syms[7],syms[8],syms[9],...syms.slice(0,7)],top5=[syms[9],syms[1],syms[3],syms[4],syms[5]];
 const r=rankSymbols(syms,[...top10,'OUTSIDEUSDT'],top5);
 a.deepEqual(r.slice(0,5).map(x=>x.symbol),top5);
 a.equal(r.length,35);a.equal(r.filter(x=>x.priority===2).length,5);
 a.equal(r.filter(x=>x.priority===3).length,25);a.ok(!r.some(x=>x.symbol==='OUTSIDEUSDT'));
});
test('history encrypted import preserves revisions; as-of excludes information seen after the decision',()=>{
 const symbol=syms[0],tf='5m', early=row('2026-12-21 22:20',S), late=row('2026-12-21 22:20',S+20,'POSITIVE');
 const a1=packHistory(key,symbol,tf,[early]);const a2=packHistory(key,symbol,tf,[late,early],a1);
 const data=readHistory(key,symbol,{'5m':a2});a.equal(data['5m'].length,2);
 a.equal(summarize(data,S+1).frames['5m'].ema,'NEGATIVE');a.equal(summarize(data,S+20).frames['5m'].ema,'POSITIVE');
 a.equal(summarize(data,S-1).frames['5m'].samples,0);
 a.throws(()=>readHistory(key,syms[1],{'5m':a2}));
 a.throws(()=>mergeRows([early,{...early,ema:'POSITIVE'}]));
});
test('bounded history reads do not block the entry loop or fabricate missing sources',async()=>{
 let clock=S,resolve;const calls=[];const q=createHistoryQueue({secret,now:()=>clock,fbRequest:async(path)=>{
  calls.push(path);return new Promise(r=>{if(!resolve)resolve=[];resolve.push(r);});
 }});
 const tops=[syms[5],syms[6]],ten=[...tops,syms[3],syms[4]];
 q.update(syms,ten,tops);
 a.equal(calls.length,2);a.equal(q.status().pending,2);
 a.ok(calls[0].endsWith('/'+tops[0]));a.ok(calls[1].endsWith('/'+tops[1]));
 a.equal(q.context(tops[0],S),null);
 q.update(syms,ten,tops);a.equal(calls.length,2);
 resolve[0]({'5m':packHistory(key,tops[0],'5m',[row('2026-12-21 22:20',S)])});resolve[1](null);
 await q.idle();a.equal(q.context(tops[0],S).frames['5m'].samples,1);
 a.equal(q.status().rows[1].status,'WAIT_AUTHORIZED_IMPORT');
 q.update(syms,ten,tops);a.equal(calls.length,4);
 a.ok(calls[2].endsWith('/'+syms[3]));a.ok(calls[3].endsWith('/'+syms[4]));
 resolve[2](null);resolve[3](null);await q.idle();
});
test('no key means no attempts to read historical account data; unavailable archive remains explicit',async()=>{
 let calls=0;const q=createHistoryQueue({secret:'',fbRequest:async()=>{calls++}});
 q.update(syms,syms.slice(0,10),syms.slice(0,5));a.equal(calls,0);a.equal(q.status().status,'DISABLED_NO_PRIVATE_KEY');
 const failed=createHistoryQueue({secret,fbRequest:async()=>{throw Error('unavailable')}});
 failed.update(syms,syms.slice(0,10),syms.slice(0,5));await failed.idle();
 a.equal(failed.status().rows[0].status,'ARCHIVE_UNAVAILABLE');a.equal(failed.context(syms[0],S),null);
});

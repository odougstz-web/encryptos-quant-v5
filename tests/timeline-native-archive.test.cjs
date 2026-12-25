const {test}=require('node:test'),a=require('node:assert/strict');
const {createTimelineNativeArchive,buildBatch,keyFrom,seal,unseal,FIELDS}=require('../cloud-worker/timeline-native-archive');
const S=1800000000000,secret='test-private-secret-32-characters-123';
const raw=(ema,exp=1)=>[['SKYAIUSDT',{'ema_trend:1m':ema,'exp_btc:1m':exp,'range_level:1m':0,'oi_trend:5m':3,'ema_trend:1D':-2,em1h:7}]];
function memory(){
 const store={};let fail=false;const writes=[];
 return {store,writes,fail:()=>{fail=true},recover:()=>{fail=false},fb:async(path,method,data)=>{
   if(fail)throw Error('unavailable');
   if(method==='GET')return store[path]??null;
   if(method==='PATCH'){for(const [p,v] of Object.entries(data))store[path+'/'+p]=v;writes.push(data);return data;}
 }};
}
test('native frames never substitute compact aliases or missing timeframe values',()=>{
 const b=buildBatch(raw(0),'1m',S,S+10);
 a.equal(b.rows.SKYAIUSDT[FIELDS.indexOf('ema_trend')],0);
 a.equal(b.rows.SKYAIUSDT[FIELDS.indexOf('range_level')],0);
 a.equal(b.rows.SKYAIUSDT[FIELDS.indexOf('oi')],null);
 a.equal(buildBatch(raw(0),'1h',S,S+10),null);
 a.equal(buildBatch(raw(0),'1W',S,S+10),null);
 a.equal(buildBatch(raw(0),'1m',S,S-1),null);
 a.equal(buildBatch(raw(0),'1m',S,S+120001),null);
});
test('encrypted history persists across restarts; no duplicate same bucket, no plaintext raw',async()=>{
 const m=memory();let clock=S+100;const contexts=[];
 const make=()=>createTimelineNativeArchive({fbRequest:m.fb,secret,now:()=>clock,writeContext:x=>contexts.push(x)});
 let c=make();c.offer(raw(-2),S);await c.idle();
 a.equal(c.health().frames['1m'].samples,1);a.equal(c.health().frames['1h'].samples,0);
 const stored=Object.keys(m.store).find(p=>p.includes('/frames/1m/'));a.ok(stored);
 a.ok(!JSON.stringify(m.store).includes('SKYAIUSDT'));
 const p=stored.replace('timeline_native_v1/','');
 a.equal(unseal(keyFrom(secret),p,m.store[stored]).rows.SKYAIUSDT[FIELDS.indexOf('ema_trend')],-2);
 a.throws(()=>unseal(keyFrom(secret),p+'wrong',m.store[stored]));
 c=make();clock+=1000;c.offer(raw(0),S+1000);await c.idle();
 a.equal(c.health().frames['1m'].samples,1);a.equal(m.writes.length,1);
 clock+=1000;c.offer(raw(6),S+2000);await c.idle();
 const latest=contexts.at(-1).symbols.SKYAIUSDT['1m'];
 a.equal(latest.ignitionHint,'EMA_POSITIVE_EXP_BTC_POSITIVE');
 a.deepEqual(latest.recentEmaTransitions.map(x=>[x.from,x.to]),[['NEGATIVE','NEUTRAL'],['NEUTRAL','POSITIVE']]);
 clock=S+60000+100;c.offer(raw(6),S+60000);await c.idle();
 a.equal(c.health().frames['1m'].samples,2);a.equal(c.health().frames['5m'].samples,1);
});
test('gap and ring rollover never report invented samples; unavailable storage is not confirmed',async()=>{
 const m=memory();let clock=S+10;const c=createTimelineNativeArchive({fbRequest:m.fb,secret,now:()=>clock});
 c.offer(raw(-1),S);await c.idle();
 clock=S+601*60000+10;c.offer(raw(1),clock-10);await c.idle();
 a.equal(c.health().frames['1m'].samples,1);
 m.fail();clock+=60000;c.offer(raw(1),clock-10);await c.idle();
 a.equal(c.health().status,'ARCHIVE_UNAVAILABLE');
 m.recover();clock+=60000;c.offer(raw(1),clock-10);await c.idle();
 a.equal(c.health().status,'RECEIVING');a.equal(c.health().frames['1m'].samples,2);
});
test('no private key means no Firebase archive writes',async()=>{
 const m=memory(),c=createTimelineNativeArchive({fbRequest:m.fb,secret:'',now:()=>S+10});
 c.offer(raw(1),S);await c.idle();a.equal(m.writes.length,0);a.equal(c.health().status,'DISABLED_NO_PRIVATE_KEY');
});
test('offline as-of reader excludes later samples and cross-slot replacements',async()=>{
 const {readArchive}=require('../tools/timeline-native-read.cjs');
 const m=memory();let clock=S+10;const c=createTimelineNativeArchive({fbRequest:m.fb,secret,now:()=>clock});
 c.offer(raw(-2),S);await c.idle();
 clock+=60000;c.offer(raw(6),S+60000);await c.idle();
 const d={state:m.store['timeline_native_v1/state'],frames:{}};
 for(const [path,e] of Object.entries(m.store)){
   const match=path.match(/\/frames\/([^/]+)\/([^/]+)$/);
   if(match)(d.frames[match[1]]??={})[match[2]]=e;
 }
 const report=readArchive(d,keyFrom(secret),{symbol:'SKYAIUSDT',asOf:S+100});
 a.equal(report.frames['1m'].length,1);a.equal(report.frames['1m'][0].fields.ema_trend,-2);
});
test('local IPC retains matching as-of observations instead of discarding faster collector updates',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {writeLocalContext,readLocalContext}=require('../cloud-worker/timeline-native-archive');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timeline-ipc-test-')),file=path.join(dir,'context.json');
 const context=t=>({schema:'encryptos.timeline.live.context.v1',source:'NATIVE_PANEL_OBSERVATIONS',sourceBatchMs:t,observedAt:t+5,symbols:{SKYAIUSDT:{}}});
 try{
  writeLocalContext(file,context(S));writeLocalContext(file,context(S+2000));writeLocalContext(file,context(S+4000));
  const prior=readLocalContext(file,S+2000,S+5000);a.equal(prior.status,'OBSERVED');a.equal(prior.context.sourceBatchMs,S+2000);
  const desk=readLocalContext(file,S+5000,S+5000);a.equal(desk.context.sourceBatchMs,S+4000);
  a.equal(readLocalContext(file,S-1,S+5000).status,'AFTER_SOURCE_BATCH');
  a.equal(readLocalContext(file,S+5000,S+125000).status,'STALE');
  a.equal(readLocalContext(file,S+4000,S+4001).context.sourceBatchMs,S+2000);
  a.equal(fs.statSync(file).mode&0o777,0o600);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('local IPC buffer bounded, future or invalid context never becomes latest desk observation',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {writeLocalContext,readLocalContext}=require('../cloud-worker/timeline-native-archive');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timeline-ipc-test-')),file=path.join(dir,'context.json');
 const context=t=>({schema:'encryptos.timeline.live.context.v1',source:'NATIVE_PANEL_OBSERVATIONS',sourceBatchMs:t,observedAt:t,symbols:{XUSDT:{}}});
 try{
  for(let i=0;i<100;i++)writeLocalContext(file,context(S+i*1000));
  a.equal(fs.readdirSync(file+'.history').length,64);
  a.equal(readLocalContext(file,S+98000,S+100000).context.sourceBatchMs,S+98000);
  fs.writeFileSync(file,'{');a.equal(readLocalContext(file,S+100000,S+100000).context.sourceBatchMs,S+99000);
  writeLocalContext(file,context(S+250000));a.equal(fs.readdirSync(file+'.history').length,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('real observed 5m OI endpoints distinguish unchanged fast ticks from a meaningful interval, no extra archive writes',async()=>{
 const m=memory();let clock=S+100;const contexts=[];const c=createTimelineNativeArchive({fbRequest:m.fb,secret,now:()=>clock,writeContext:x=>contexts.push(x)});
 const sample=async (offset,oi)=>{clock=S+offset+100;c.offer([['SKYAIUSDT',{'oi:5m':oi}]],S+offset);await c.idle();return contexts.at(-1).symbols.SKYAIUSDT['5m'];};
 a.equal((await sample(0,100)).oiWindow,null);
 a.equal((await sample(2000,100)).oiDelta,0);
 a.equal((await sample(120000,110)).oiWindow,null);
 const last=await sample(300000,110);a.equal(last.oiDelta,0);a.equal(last.oiWindow.direction,'UP');a.equal(last.oiWindow.gapMs,300000);a.ok(Math.abs(last.oiWindow.changePct-10)<1e-8);
 a.equal((await sample(900000,115)).oiWindow,null,'missing interval must not imply unchanged OI');
 a.equal(c.health().frames['5m'].samples,3);
});

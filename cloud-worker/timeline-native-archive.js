'use strict';
// Downstream of the existing native F1 export. No browser requests, no
// new provider extraction, no synthetic candle timestamps or derived aliases.
const crypto=require('node:crypto'),fs=require('node:fs');
const ROOT='timeline_native_v1', SCHEMA='encryptos.timeline.native.observation.v1';
const FRAMES={'1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1D':86400000,'1W':604800000};
const FIELDS=['price','price_change','oi','oi_trend','lsr','lsr_trend','ema_trend','trades','trades_level','trades_minute','trades_second','rsi','exp','exp_btc','range_level'];
const LIMIT=600, MAX_AGE=120000;
const OI_SAMPLE_MS=30000,OI_MIN_MS=240000,OI_MAX_MS=360000,OI_KEEP_MS=390000;
const nativeSymbol=s=>/^[A-Z0-9]{1,25}USDT$/.test(s);
function scalar(v){
  if(Array.isArray(v)){if(v.length!==1)return null;v=v[0];}
  return (typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v))?Number(v):null;
}
function nativeFrame(raw,tf){
  const values=FIELDS.map(k=>scalar(raw?.[k+':'+tf]));
  return values.some(v=>v!==null)?values:null;
}
function buildBatch(entries,tf,ts,observedAt){
  if(!FRAMES[tf]||!Number.isSafeInteger(ts)||!Number.isSafeInteger(observedAt)||ts>observedAt||observedAt-ts>MAX_AGE)return null;
  const rows={};for(const [sym,raw] of entries||[]){
    if(!nativeSymbol(sym)||Object.keys(rows).length>=36||rows[sym])continue;
    const v=nativeFrame(raw,tf);if(v)rows[sym]=v;
  }
  if(!Object.keys(rows).length)return null;
  return {schema:SCHEMA,source:'EASSETS_EXISTING_NATIVE_F1_EXPORT',tf,bucket:Math.floor(ts/FRAMES[tf]),sourceBatchMs:ts,observedAt,fields:FIELDS,rows};
}
function keyFrom(secret){
  if(typeof secret!=='string'||secret.length<24)return null;
  return Buffer.from(crypto.hkdfSync('sha256',Buffer.from(secret),Buffer.from('encryptos-private-timeline-archive-v1'),Buffer.from('aes-256-gcm'),32));
}
function seal(key,path,obj){
  const iv=crypto.randomBytes(12),enc=crypto.createCipheriv('aes-256-gcm',key,iv);
  enc.setAAD(Buffer.from(ROOT+'/'+path));
  const data=Buffer.concat([enc.update(JSON.stringify(obj),'utf8'),enc.final()]);
  return {v:1,iv:iv.toString('base64'),tag:enc.getAuthTag().toString('base64'),data:data.toString('base64')};
}
function unseal(key,path,e){
  if(!e||e.v!==1)throw Error('invalid encrypted record');
  const dec=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'base64'));
  dec.setAAD(Buffer.from(ROOT+'/'+path));dec.setAuthTag(Buffer.from(e.tag,'base64'));
  return JSON.parse(Buffer.concat([dec.update(Buffer.from(e.data,'base64')),dec.final()]).toString('utf8'));
}
function trend(v){return v===null||v===undefined?null:v>0?'POSITIVE':v<0?'NEGATIVE':'NEUTRAL';}
function compareFrame(before,after,sym){
  const p=before?.rows?.[sym],q=after?.rows?.[sym];
  if(!q)return null;
  const index=k=>FIELDS.indexOf(k), val=(v,k)=>v?.[index(k)]??null;
  const delta=k=>val(p,k)!==null&&val(q,k)!==null?val(q,k)-val(p,k):null;
  const prevEMA=trend(val(p,'ema_trend')),ema=trend(val(q,'ema_trend'));
  const gap=before?after.sourceBatchMs-before.sourceBatchMs:null;
  // This is the interval between observed samples, NOT a reconstructed
  // exact flip time or an assigned close for any candle.
  return {observedAt:after.observedAt,sourceBatchMs:after.sourceBatchMs,previousBatchMs:before?.sourceBatchMs??null,
    gapMs:gap,ema,emaPrevious:prevEMA,emaChanged:prevEMA!==null&&ema!==null&&prevEMA!==ema,
    oiDelta:delta('oi'),oiTrend:val(q,'oi_trend'),lsrTrend:val(q,'lsr_trend'),expBtc:val(q,'exp_btc'),
    expBtcDelta:delta('exp_btc'),range:val(q,'range_level'),rangePrevious:val(p,'range_level'),trades:val(q,'trades_minute'),tradesChange:delta('trades_minute')};
}
// A distinct observed window avoids reporting every unchanged two-second
// panel tick as proof of flat OI. Do not invent candles or native units.
// Retain only up to 14 sampled endpoints per currently observed symbol.
function observeOiWindow(memory,batch,sym){
  const v=batch.rows[sym]?.[FIELDS.indexOf('oi')],at=batch.sourceBatchMs;
  if(!(Number.isFinite(v)&&v>0)||!Number.isSafeInteger(at))return null;
  const kept=(memory.get(sym)||[]).filter(x=>x.at<at&&at-x.at<=OI_KEEP_MS);
  const prior=kept.filter(x=>at-x.at>=OI_MIN_MS&&at-x.at<=OI_MAX_MS)
    .sort((a,b)=>Math.abs(at-a.at-300000)-Math.abs(at-b.at-300000))[0];
  if(!kept.length||at-kept.at(-1).at>=OI_SAMPLE_MS)kept.push({at,value:v});
  memory.delete(sym);memory.set(sym,kept.slice(-14));
  while(memory.size>160)memory.delete(memory.keys().next().value);
  if(!prior)return null;
  const delta=v-prior.value;
  return {kind:'NATIVE_PANEL_OI_OBSERVATION_WINDOW',previousBatchMs:prior.at,sourceBatchMs:at,
    gapMs:at-prior.at,direction:delta>0?'UP':delta<0?'DOWN':'FLAT',changePct:delta/prior.value*100};
}
function createTimelineNativeArchive({fbRequest,secret,now=Date.now,writeContext,log=()=>{}}){
  const key=keyFrom(secret);
  const oiMemory=new Map();
  let state=null, previous={}, livePrevious={}, recentChanges={}, queue=null, busy=false, lastSource=0, lastArchiveAt=0;
  let status=key?'WAITING_SOURCE':'DISABLED_NO_PRIVATE_KEY';
  const path=(tf,bucket)=>'frames/'+tf+'/'+String(bucket%LIMIT);
  const read=async p=>fbRequest(ROOT+'/'+p,'GET',null,true);
  async function init(){
    if(state)return;
    const raw=await read('state');
    if(raw===null){state={version:1,frames:{}};return;}
    const s=unseal(key,'state',raw);
    if(s.version!==1||!s.frames||typeof s.frames!=='object')throw Error('invalid archive cursor');
    const recovered={};
    for(const [tf,x] of Object.entries(s.frames)){
      if(!FRAMES[tf]||!Number.isSafeInteger(x.bucket)||!Array.isArray(x.buckets)||x.buckets.length!==x.count||x.count<1||x.count>LIMIT)throw Error('invalid archive frame');
      const p=path(tf,x.bucket), value=unseal(key,p,await read(p));
      if(value.schema!==SCHEMA||value.tf!==tf||value.bucket!==x.bucket)throw Error('archive cursor mismatch');
      recovered[tf]=value;
    }
    state=s; previous=recovered; livePrevious={...recovered};
  }
  function offer(entries,ts){
    if(!key||!Number.isSafeInteger(ts)||ts<=lastSource)return;
    // Retain one immutable source observation, isolated from the ranker's objects.
    const captured=now(), batches={};
    for(const tf of Object.keys(FRAMES)){
      const b=buildBatch(entries,tf,ts,captured);if(b)batches[tf]=b;
    }
    if(!Object.keys(batches).length)return;
    lastSource=ts;queue={batches,ts,captured};
    if(!busy)void drain();
  }
  async function drain(){
    busy=true;
    try {
      while(queue){
        const item=queue;queue=null;
        await init();
        const updates={}, cursor={version:1,frames:{...state.frames}}, summaries={};
        for(const [tf,b] of Object.entries(item.batches)){
          const old=livePrevious[tf];
          if(old&&b.sourceBatchMs<=old.sourceBatchMs)continue;
          for(const sym of Object.keys(b.rows)){
            const compare=compareFrame(old,b,sym);
            const base=compareFrame(previous[tf],b,sym);
            const k=sym+'/'+tf;
            const oiWindow=tf==='5m'?observeOiWindow(oiMemory,b,sym):null;
            if(compare.emaChanged&&compare.gapMs>0&&compare.gapMs<=MAX_AGE){
              const existing=(recentChanges[k]||[]).filter(e=>b.sourceBatchMs-e.at<=300000);
              existing.push({from:compare.emaPrevious,to:compare.ema,at:b.sourceBatchMs,previousAt:compare.previousBatchMs,expBtcDelta:compare.expBtcDelta});
              recentChanges[k]=existing.slice(-3);
            }
            const transitions=(recentChanges[k]||[]).filter(e=>b.sourceBatchMs-e.at<=300000);
            (summaries[sym]??={})[tf]={...compare,...(tf==='5m'?{oiWindow}:{}),bucketOiDelta:base?.oiDelta??null,bucketExpBtcDelta:base?.expBtcDelta??null,
              recentEmaTransitions:transitions,ignitionHint:tf==='1m'&&transitions.at(-1)?.to==='POSITIVE'&&
                compare.ema==='POSITIVE'&&compare.expBtc>0?'EMA_POSITIVE_EXP_BTC_POSITIVE':null};
          }
          livePrevious[tf]=b;
          // One observed sample per frame bucket; no fictitious missing rows.
          if(cursor.frames[tf]&&b.bucket<=cursor.frames[tf].bucket)continue;
          const p=path(tf,b.bucket);updates[p]=seal(key,p,b);
          const buckets=[...(state.frames[tf]?.buckets||[]).filter(x=>x>=b.bucket-LIMIT+1),b.bucket];
          cursor.frames[tf]={bucket:b.bucket,buckets,count:buckets.length,observedAt:b.observedAt};
        }
        if(Object.keys(updates).length){
          updates.state=seal(key,'state',cursor);
          const ok=await fbRequest(ROOT,'PATCH',updates,true,{silent:true});
          if(!ok)throw Error('archive write not confirmed');
          state=cursor;lastArchiveAt=now();for(const [tf,b] of Object.entries(item.batches))if(state.frames[tf]?.bucket===b.bucket&&(!previous[tf]||b.bucket>previous[tf].bucket))previous[tf]=b;
        }
        for(const [sym,points] of oiMemory)if(!points.some(x=>item.ts-x.at<=OI_KEEP_MS))oiMemory.delete(sym);
        for(const k of Object.keys(recentChanges))if(!recentChanges[k].some(e=>item.ts-e.at<=300000))delete recentChanges[k];
        if(writeContext)writeContext({schema:'encryptos.timeline.live.context.v1',source:'NATIVE_PANEL_OBSERVATIONS',sourceBatchMs:item.ts,observedAt:item.captured,symbols:summaries});
        status='RECEIVING';
      }
    }catch(e){status='ARCHIVE_UNAVAILABLE';state=null;previous={};livePrevious={};recentChanges={};oiMemory.clear();log('TL-NATIVE','Archive unavailable; original collector and Paper unaffected.');}
    finally{busy=false;if(queue)void drain();}
  }
  function health(){
    return {mode:'ENCRYPTED_NATIVE_OBSERVATIONS_ONLY',status,lastSourceMs:lastSource||null,lastArchiveAt:lastArchiveAt||null,
      frames:Object.fromEntries(Object.keys(FRAMES).map(tf=>[tf,{samples:state?state.frames?.[tf]?.count??0:null,lastObservedAt:state?.frames?.[tf]?.observedAt??null,limit:LIMIT}])),
      timelineBackfill:'NOT_IMPORTED',sourceTimestampKind:'PANEL_RECEIPT_NOT_CANDLE_CLOSE'};
  }
  return {offer,health,idle:async()=>{while(busy)await new Promise(r=>setTimeout(r,5));}};
}
// Local IPC producer writes immutable recent observations as well as the latest
// snapshot. This prevents a faster collector from overwriting the exact context
// of the panel batch that the slower worker is evaluating.
const IPC_TTL=120000,IPC_LIMIT=64;
function validContext(data,asOf,now){
  return Number.isSafeInteger(asOf)&&Number.isSafeInteger(now)&&
    data?.schema==='encryptos.timeline.live.context.v1'&&data.source==='NATIVE_PANEL_OBSERVATIONS'&&
    Number.isSafeInteger(data.sourceBatchMs)&&Number.isSafeInteger(data.observedAt)&&
    data.sourceBatchMs<=asOf&&data.sourceBatchMs<=data.observedAt&&data.observedAt<=now&&
    now-data.sourceBatchMs<=IPC_TTL&&data.symbols&&typeof data.symbols==='object';
}
function atomicContext(file,obj){
  const tmp=file+'.'+process.pid+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(obj),{mode:0o600});fs.renameSync(tmp,file);}
  finally{try{fs.unlinkSync(tmp);}catch(_){}}
}
function writeLocalContext(file,obj){
  if(!validContext(obj,obj?.sourceBatchMs,obj?.observedAt))return;
  const dir=file+'.history';
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  atomicContext(dir+'/'+obj.sourceBatchMs+'.json',obj);
  atomicContext(file,obj);
  const names=fs.readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort((a,b)=>parseInt(b)-parseInt(a));
  for(const [i,name] of names.entries()){
    if(i<IPC_LIMIT&&Number.parseInt(name)>=obj.sourceBatchMs-IPC_TTL)continue;
    try{fs.unlinkSync(dir+'/'+name);}catch(_){}
  }
}
function readLocalContext(file,asOf,now=Date.now()){
  if(!Number.isSafeInteger(asOf)||!Number.isSafeInteger(now))return {context:null,status:'INVALID_SCOPE'};
  const read=p=>{try{return JSON.parse(fs.readFileSync(p,'utf8'));}catch{return null;}};
  const latest=read(file);
  // The latest observation is sufficient only when it is in the requested
  // source window. A prior matching record must not be replaced by future data.
  if(validContext(latest,asOf,now))return {context:latest,status:'OBSERVED'};
  const dir=file+'.history';let names=[];
  try{names=fs.readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)&&Number.parseInt(n)<=asOf&&now-Number.parseInt(n)<=IPC_TTL)
    .sort((a,b)=>parseInt(b)-parseInt(a)).slice(0,IPC_LIMIT);}catch(_){}
  for(const name of names){
    const value=read(dir+'/'+name);if(validContext(value,asOf,now)&&value.sourceBatchMs===Number.parseInt(name))
      return {context:value,status:'OBSERVED'};
  }
  return {context:null,status:!latest?'NO_LOCAL_SNAPSHOT':latest.sourceBatchMs>asOf?'AFTER_SOURCE_BATCH':
    now-latest.sourceBatchMs>IPC_TTL?'STALE':'INVALID_CONTEXT'};
}
module.exports={createTimelineNativeArchive,buildBatch,compareFrame,keyFrom,seal,unseal,writeLocalContext,readLocalContext,FRAMES,FIELDS};

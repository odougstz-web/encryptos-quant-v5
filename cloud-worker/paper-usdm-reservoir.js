'use strict';
// Public USD-M history only, independent of ranking, Paper, credentials and order execution.
// Official all-market mark feed discovers contract names; only final native KLINES are stored.
const {decode}=require('./paper-usdm-stream');
const ROOT='paper_usdm_reservoir_v1', TF='5m', STEP=300000, RING=144;
const MACRO_RINGS=Object.freeze({'1h':24});
const MACRO_STEPS=Object.freeze({'1h':3600000});
const MAX_SYMBOLS=1200, SHARD_SIZE=120, MAX_SHARDS=Math.ceil(MAX_SYMBOLS/SHARD_SIZE);
const MAX_PENDING=MAX_SYMBOLS*12, BATCH=250;
const HOST='wss://fstream.binance.com/market/stream?streams=';
const MARKET_CATALOG='!markPrice@arr@1s';
const symbolOk=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
const wsName=s=>s.toLowerCase()+'@kline_'+TF;
const MINUTE_STEP=60000, MINUTE_RING=80, BTC_MINUTE_RING=239;
const minuteCap=s=>s==='BTCUSDT'?BTC_MINUTE_RING:MINUTE_RING;
function catalogSymbols(message,at){
  let j;try{j=JSON.parse(message);}catch{return [];}
  if(j?.stream!==MARKET_CATALOG||!Array.isArray(j.data))return [];
  return [...new Set(j.data.filter(x=>x?.e==='markPriceUpdate'&&symbolOk(x.s)&&(x.st===undefined||x.st===1)&&
    Number.isSafeInteger(x.E)&&x.E<=at+1000&&at-x.E<=15000).map(x=>x.s))];
}
function createReservoir({lane,write,warmMinute=false,warmMacro=false,now=Date.now,makeSocket=url=>new WebSocket(url),onLog=()=>{}}={}){
  if(!['a','b'].includes(lane)||typeof write!=='function')throw new TypeError('Reservoir lane and writer required');
  const known=new Set(), shards=[], dirty=new Map(), latest=new Map(), minutes=new Map(), macroLatest=new Map();
  let lastMinuteFinal=0;
  const streamNames=s=>[wsName(s),...(warmMinute?[s.toLowerCase()+'@kline_1m']:[]),
    ...(warmMacro?Object.keys(MACRO_RINGS).map(tf=>s.toLowerCase()+'@kline_'+tf):[])];
  let catalog=null,catalogAt=0,catalogDue=0,catalogStarted=0,lastSaved=0,lastFinal=0,saved=0,dropped=0,busy=null,stopped=false,lastFlush=0,serial=0;
  function report(msg){try{onLog(msg);}catch{}}
  function addSymbols(input){
    for(const s of input||[]){
      if(!symbolOk(s)||known.has(s)||known.size>=MAX_SYMBOLS)continue;
      let shard=shards.find(x=>x.desired.size<SHARD_SIZE);
      if(!shard){
        if(shards.length>=MAX_SHARDS)break;
        shard={desired:new Set(),socket:null,sent:new Set(),due:0,last:0,started:0,pendingAck:null};shards.push(shard);
      }
      shard.desired.add(s);known.add(s);
    }
  }
  function disconnectShard(shard){
    const old=shard.socket;shard.socket=null;shard.sent.clear();shard.pendingAck=null;
    shard.due=now()+5000;try{old?.close();}catch{}
  }
  function remember(message,shard){
    // Open updates are not deserialized, written or retained; no current price in this store.
    if(typeof message!=='string'||!/"x"\s*:\s*true/.test(message))return;
    try{const type=JSON.parse(message)?.data?.st;if(type!==undefined&&type!==1)return;}catch{return;}
    const p=decode(message,now());
    if(!p?.closed||!shard.desired.has(p.sym))return;
    if(p.tf==='1m'&&warmMinute){
      // Only a bounded volatile tail: never write all-market minute data to Firebase.
      let ring=minutes.get(p.sym);if(!ring){ring=new Map();minutes.set(p.sym,ring);}
      const end=Math.floor(now()/MINUTE_STEP)*MINUTE_STEP,cap=minuteCap(p.sym);
      if(p.packed[0]<end-cap*MINUTE_STEP||p.packed[0]>=end||ring.has(p.packed[0]))return;
      ring.set(p.packed[0],p.packed);lastMinuteFinal=now();
      for(const t of ring.keys())if(t<end-cap*MINUTE_STEP)ring.delete(t);
      return;
    }
    // Slow macro closes are cheap and preserve context before a contract
    // becomes a candidate. Same native final source, bounded per TF, never
    // a selection signal or live price. Separate dedupe from the 5m stream.
    if(warmMacro&&Object.hasOwn(MACRO_RINGS,p.tf)){
      const step=MACRO_STEPS[p.tf],cap=MACRO_RINGS[p.tf],key=p.sym+':'+p.tf;
      const end=Math.floor(now()/step)*step;
      if(p.packed[0]<end-cap*step||p.packed[0]>=end||p.packed[0]<=(macroLatest.get(key)??0))return;
      macroLatest.set(key,p.packed[0]);
      dirty.set(p.sym+'/'+p.tf+'/r'+String(Math.floor(p.packed[0]/step)%cap),p.packed);
      while(dirty.size>MAX_PENDING){dirty.delete(dirty.keys().next().value);dropped++;}
      return;
    }
    if(p.tf!==TF||p.packed[0]<=(latest.get(p.sym)??0))return;
    latest.set(p.sym,p.packed[0]);lastFinal=now();
    const slot=Math.floor(p.packed[0]/STEP)%RING;
    dirty.set(p.sym+'/'+TF+'/r'+String(slot),p.packed);
    while(dirty.size>MAX_PENDING){dirty.delete(dirty.keys().next().value);dropped++;}
  }
  function connectShard(shard){
    if(shard.socket||now()<shard.due||!shard.desired.size)return;
    const starting=[...shard.desired], url=HOST+starting.flatMap(streamNames).join('/');
    shard.started=now();
    try{
      const socket=makeSocket(url);shard.socket=socket;shard.sent=new Set(starting);shard.last=0;
      socket.addEventListener('message',event=>{
        if(stopped||shard.socket!==socket)return;
        shard.last=now();
        if(shard.pendingAck){
          // Subscription errors may arrive as either legacy code/msg or error.
          try {const j=JSON.parse(event.data);if(j?.id===shard.pendingAck.id){
            if(j.result===null&&!j.error){for(const s of shard.pendingAck.symbols)shard.sent.add(s);shard.pendingAck=null;}
            else {report('wide_subscribe_refused');disconnectShard(shard);return;}
          }}catch{}
        }
        remember(event.data,shard);
      });
      socket.addEventListener('error',()=>{if(shard.socket===socket)disconnectShard(shard);});
      socket.addEventListener('close',()=>{if(shard.socket===socket)disconnectShard(shard);});
    }catch{shard.due=now()+10000;report('wide_connect_failed');}
  }
  function catalogTick(){
    const at=now();
    if(catalog&&((!catalogAt&&at-catalogStarted>20000)||(catalogAt&&at-catalogAt>30000))){
      const old=catalog;catalog=null;catalogDue=at+5000;try{old.close();}catch{}
    }
    if(catalog||at<catalogDue)return;
    try{
      const socket=makeSocket(HOST+MARKET_CATALOG);catalog=socket;catalogStarted=at;catalogAt=0;
      socket.addEventListener('message',e=>{
        if(stopped||catalog!==socket)return;
        const symbols=catalogSymbols(e.data,now());if(symbols.length){catalogAt=now();addSymbols(symbols);}
      });
      const retry=()=>{if(catalog!==socket)return;catalog=null;catalogDue=now()+5000;try{socket.close();}catch{}};
      socket.addEventListener('error',retry);socket.addEventListener('close',retry);
    }catch{catalogDue=at+10000;report('wide_catalog_unavailable');}
  }
  function tick(){
    if(stopped)return;catalogTick();
    const at=now();
    for(const shard of shards){
      if(shard.socket&&(((shard.last||shard.started)+45000<at)||(shard.pendingAck&&at-shard.pendingAck.at>15000)))disconnectShard(shard);
      connectShard(shard);
      if(shard.socket?.readyState!==1||shard.pendingAck)continue;
      const missing=[...shard.desired].filter(s=>!shard.sent.has(s));
      if(missing.length){
        const id=++serial;shard.pendingAck={id,at,symbols:missing};
        try{shard.socket.send(JSON.stringify({method:'SUBSCRIBE',params:missing.flatMap(streamNames),id}));}catch{disconnectShard(shard);}
      }
    }
  }
  async function flush(force=false){
    if(busy)return busy;
    if(!dirty.size||(!force&&now()-lastFlush<5000))return;
    lastFlush=now();
    busy=(async()=>{
      // Max 250 rows per ACK-only write. Preserve newer replacements after races.
      const n=force?Math.ceil(dirty.size/BATCH):Math.min(5,Math.ceil(dirty.size/BATCH));
      for(let i=0;i<n&&dirty.size;i++){
        const b=new Map([...dirty].slice(0,BATCH));
        try{await write(ROOT+'/'+lane,Object.fromEntries(b));}
        catch{report('wide_history_write_failed');break;}
        for(const [k,v] of b)if(dirty.get(k)===v)dirty.delete(k);
        saved+=b.size;lastSaved=now();
      }
    })();
    try{await busy;}finally{busy=null;}
  }
  function close(){
    stopped=true;const old=catalog;catalog=null;try{old?.close();}catch{}
    for(const shard of shards)disconnectShard(shard);
  }
  function minuteHistory(sym){
    if(!warmMinute||!known.has(sym))return [];
    const end=Math.floor(now()/MINUTE_STEP)*MINUTE_STEP;
    return [...(minutes.get(sym)?.values()||[])].filter(p=>p[0]>=end-minuteCap(sym)*MINUTE_STEP&&p[0]<end).map(p=>p.slice());
  }
  function minuteStatus(){
    const end=Math.floor(now()/MINUTE_STEP)*MINUTE_STEP;
    let ready=0,slots=0;
    for(const [sym,ring] of minutes){
      const floor=end-minuteCap(sym)*MINUTE_STEP;
      for(const t of ring.keys())if(t<floor)ring.delete(t);
      slots+=ring.size;
      const required=sym==='BTCUSDT'?239:44;
      let n=0;while(n<required&&ring.has(end-(n+1)*MINUTE_STEP))n++;
      if(n===required)ready++;
    }
    return {mode:warmMinute?'VOLATILE_PROMOTION_ONLY':'OFF',ready,slots,ring:MINUTE_RING,btcRing:BTC_MINUTE_RING,lastFinalAt:lastMinuteFinal||null};
  }
  function status(){return {mode:'MARKET_HISTORY_ONLY',source:'BINANCE_USDM_NATIVE_KLINE',catalogSource:MARKET_CATALOG,
    catalogAt:catalogAt||null,trackedSymbols:known.size,maxSymbols:MAX_SYMBOLS,shards:shards.length,
    receivingShards:shards.filter(s=>s.last&&now()-s.last<=45000&&s.socket?.readyState===1).length,
    finalSymbols:latest.size,ring:RING,lastFinalAt:lastFinal||null,lastSavedAt:lastSaved||null,saved,pending:dirty.size,dropped,minuteWarm:minuteStatus(),macroWarm:{enabled:warmMacro,rings:MACRO_RINGS,final1h:[...macroLatest.keys()].filter(k=>k.endsWith(':1h')).length}};}
  return {updateRoster:addSymbols,tick,flush,close,status,minuteHistory};
}
module.exports={createReservoir,catalogSymbols,ROOT,TF,STEP,RING,MAX_SYMBOLS,SHARD_SIZE,MAX_PENDING,MACRO_RINGS,MACRO_STEPS};

'use strict';

// Market-data-only backup, independent of execution, chat and ledger.
const {createPaperUsdmStream}=require('./paper-usdm-stream');
const {createReservoir}=require('./paper-usdm-reservoir');
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('./firebase-write-ack');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const ROOT='paper_usdm_recorder_v1';
function roster(batch,at){
  if(!Number.isSafeInteger(batch?.ts)||batch.ts>at||at-batch.ts>=120000)return null;
  return Object.entries(batch.coins||{}).filter(([s,c])=>/^[A-Z0-9]{1,25}USDT$/.test(s)&&
    Number.isSafeInteger(Number(c?.__panelRank))&&Number(c.__panelRank)>=1&&Number(c.__panelRank)<=35)
    .sort((a,b)=>a[1].__panelRank-b[1].__panelRank).map(([s])=>s).slice(0,35);
}
// Roster membership is not position lifetime. A new recorder turn must
// protect already-open positions even if their native rank has disappeared.
// Read only compact, fresh Desk receipts, never orders or the full ledger.
function managementPins(ledger,watches,at){
  if(!ledger?.ready||!ledger.migrationsReady||!Number.isSafeInteger(ledger.publishedAt)||
     ledger.publishedAt>at||at-ledger.publishedAt>180000||!Number.isSafeInteger(ledger.summary?.openCount))return null;
  const safe=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
  const raw=ledger.summary.open??[];
  const open=Array.isArray(raw)?raw:Object.values(raw);
  if(open.length!==ledger.summary.openCount)return null;
  const positions=[...new Set(open.filter(p=>p?.status==='OPEN'&&safe(p.symbol)).map(p=>p.symbol))];
  if(positions.length!==open.length)return null;
  const reentries=Object.values(watches||{}).filter(w=>safe(w?.symbol)&&
    [1,2].includes(w.watchVersion)&&Number.isSafeInteger(w.closedMs)&&w.closedMs<=at&&
    at-w.closedMs<(w.watchVersion===2?60:30)*60000&&
    !positions.includes(w.symbol)).sort((a,b)=>b.closedMs-a.closedMs).map(w=>w.symbol);
  return {positions,reentries:[...new Set(reentries)]};
}
async function main(){
  const lane=process.env.PAPER_RECORDER_LANE;
  if(!['a','b'].includes(lane)||typeof WebSocket!=='function')throw Error('Recorder configuration requires a lane and WebSocket');
  const db=new URL(process.env.FIREBASE_DB_URL||'https://encryptos-cloud-default-rtdb.firebaseio.com');
  if(db.protocol!=='https:'||db.username||db.password||db.search||db.hash)throw Error('Invalid Firebase HTTPS origin');
  const secret=process.env.FIREBASE_SECRET||'';
  const request=async (path,method='GET',data,responseMode)=>{
    const endpoint=new URL('/encryptos_v5/'+path+'.json',db);
    if(secret)endpoint.searchParams.set('auth',secret);
    const response=await fetch(firebaseRequestUrl(endpoint,method,responseMode),{method,redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
    if(!response.ok)throw Error('Firebase HTTP '+response.status);
    return firebaseSuccessBody(response,responseMode);
  };
  const key=ROOT+'/'+lane;
  // Redundant native 1m only for the same bounded roster; do not expand
  // the all-market 5m reservoir, ranking or strategy.
  const recordedTfs=['1m','5m','15m','1h','4h','1d'];
  const tape=createPaperUsdmStream({storageKey:key,recordedTfs,warmTfs:['1m','5m'],
    read:path=>request(path),write:(path,changes)=>request(path,'PATCH',changes,ACK_ONLY),
    onLog:msg=>console.warn('Recorder '+lane+': '+msg)});
  const reservoir=createReservoir({lane,warmMinute:true,warmMacro:true,write:(path,changes)=>request(path,'PATCH',changes,ACK_ONLY),onLog:msg=>console.warn('Reservoir '+lane+': '+msg)});
  let stop=false;
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{stop=true;});
  // Stagger lane turnover as well as cron start times; bootstrapping both
  // together must not make their first rotation simultaneous.
  const deadline=Date.now()+(lane==='b'?105:88)*60000;
  let promotedMinuteSlots=0,nextRead=0,nextStatus=0,nextPins=0,lastRoster=[],pins={positions:[],reentries:[]};
  try{
    while(!stop&&Date.now()<deadline){
      const at=Date.now();
      if(at>=nextRead){
        nextRead=at+20000;
        try{
          const symbols=roster(await request('standardized_latest'),Date.now());
          if(symbols?.length){lastRoster=symbols;reservoir.updateRoster(symbols);}
        }catch{console.warn('Recorder '+lane+': eAssets roster unavailable');}
      }
      if(at>=nextPins){
        nextPins=at+60000;
        try{
          const [ledger,watches]=await Promise.all([request('desk_live_radar/paperLedger'),request('desk_live_radar/paperReentryWatch')]);
          const next=managementPins(ledger,watches,Date.now());
          if(next)pins=next;
        }catch{console.warn('Recorder '+lane+': management pins unavailable');}
      }
      tape.updateSymbols(lastRoster,[...pins.positions,...pins.reentries],pins.reentries);
      tape.tick();
      reservoir.tick();
      // Promote only newly available real closes for the unchanged native
      // roster and management pins; all other 1m bars remain in memory.
      for(const sym of new Set([...lastRoster,...pins.positions,...pins.reentries]))
        promotedMinuteSlots+=tape.promoteNativeMinuteHistory(sym,reservoir.minuteHistory(sym));
      void reservoir.flush();
      await tape.flush();
      if(at>=nextStatus){
        nextStatus=at+60000;
        const {state,nativeSymbols,history5m,lastEventAt,multiFrameBackup,historyByTf,persistence}=tape.status();
        try{await request(ROOT+'/health/'+lane,'PUT',{state,nativeSymbols,ready:history5m.ready,
          lastEventAt,recordedTfs,historyByTf,persistence,managementPins:pins,microPriority:multiFrameBackup.microPriority,ring5m:multiFrameBackup.ring5m,promotedMinuteSlots,reservoir:reservoir.status(),at:Date.now(),commit:process.env.GITHUB_SHA||null},ACK_ONLY);}
        catch{console.warn('Recorder '+lane+': health write unavailable');}
      }
      if(!stop)await sleep(2500);
    }
  }finally{
    reservoir.close();tape.close();
    const handoff=await tape.flush(true);
    if(handoff.pending||handoff.dropped)console.warn('Recorder '+lane+': handoff_history_incomplete pending='+handoff.pending+' dropped='+handoff.dropped+' error='+(handoff.lastError||'NONE'));
    await reservoir.flush(true);await reservoir.flush(true);
  }
}
if(require.main===module)main().catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports={roster,managementPins};

'use strict';

// Closed candle snapshots from the official USD-M market stream.
// One bounded subscription and a ring of receipt-stamped, exchange-final bars.
const MS = Object.freeze({'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000});
const CAP = 64;
const MINUTE_CAP = CAP * 5;
// 12 hours of final 5m candles: enough to reconstruct 44 x 15m windows.
// New slots have their own prefix so the former modulo-64 ring is not
// overwritten during the migration; old slots remain a bounded read source.
const FIVE_CAP=144;
const capFor = (tf,sym) => tf==='1m'?MINUTE_CAP:tf==='1h'?96:tf==='4h'?168:tf==='1d'?48:
  sym==='BTCUSDT'&&(tf==='5m'||tf==='15m')?240:tf==='5m'?FIVE_CAP:CAP;
const minClosed=(sym,tf)=>tf==='1h'?95:tf==='4h'?71:tf==='1d'?12:
  sym==='BTCUSDT'&&['1m','5m','15m'].includes(tf)?239:44;
const AGG = 'BINANCE_USDM_FINAL_1M_AGGREGATE';
const AGG15 = 'BINANCE_USDM_FINAL_5M_AGGREGATE';
const MAX_NATIVE_SYMBOLS = 35;
const MAX_SYMBOLS = 60;
const KEEP_RECENT_MS = 4 * 60 * 60 * 1000;
const KEY = 'paper_usdm_stream_v1';
const REST = 'BINANCE_USDM_PUBLIC_REST';
const WS = 'BINANCE_USDM_PUBLIC_WS';
const RECORDER = 'BINANCE_USDM_RECORDER_WS';
const ARCHIVE='BINANCE_USDM_PUBLIC_ARCHIVE_1H', ARCHIVE_AGG='BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE';
const MACRO_FRAMES=['1h','4h','1d'];
const CYCLE_DEPTH={'4h':168,'1d':48};
const CHILD={'5m':'1m','15m':'5m','1h':'15m','4h':'1h','1d':'4h'};
const AGG_MACRO='BINANCE_USDM_FINAL_ALIGNED_AGGREGATE';
const HISTORY_REQUIRED = 44;
const FLUSH_BATCH_LIMIT=256, MIN_FLUSH_BATCH=16, NORMAL_BATCH_LIMIT=3, SHUTDOWN_BATCH_LIMIT=8;
const WARM_RETRY_MS = 180000;
const BOOT_TF = '5m';
const HOST = 'wss://fstream.binance.com/market/stream?streams=';
const symbolOk = s => typeof s === 'string' && /^[A-Z0-9]{1,25}USDT$/.test(s);
const num = x => typeof x === 'number' || (typeof x === 'string' && x.trim()) ? Number(x) : NaN;

function decode(message, now) {
  let parsed;
  try { parsed = JSON.parse(message); } catch { return null; }
  const d=parsed?.data,k=d?.k, sym=k?.s,tf=k?.i,step=MS[tf];
  if (d?.e!=='kline'||!symbolOk(sym)||sym!==d.s||!step||parsed.stream!==sym.toLowerCase()+'@kline_'+tf||
      typeof k.x!=='boolean'||!Number.isSafeInteger(k.t)||k.t<=0||k.t%step||k.T!==k.t+step-1||
      !Number.isSafeInteger(d.E)||d.E<k.t||d.E>now+1000||now-d.E>15000||
      (k.x?(now<=k.T||d.E<=k.T):(d.E>k.T||now>k.T))) return null;
  const packed=[k.t,k.T,d.E,now,num(k.o),num(k.h),num(k.l),num(k.c),num(k.v),num(k.q),num(k.Q),k.n];
  return toRow(packed,sym,tf,k.x,now)?{sym,tf,packed,closed:k.x}:null;
}

function toRow(a,sym,tf,closed,now){
  const historical=closed&&[REST,RECORDER,ARCHIVE,ARCHIVE_AGG].includes(a?.[12]);
  if(!Array.isArray(a)||a.length!==(historical?13:12)||!a.slice(0,12).every(Number.isFinite))return null;
  const [openMs,closeMs,eventMs,arrivalMs,open,high,low,close,base,quote,buy,trades]=a;
  const step=MS[tf];
  if(!step||![openMs,closeMs,eventMs,arrivalMs,trades].every(Number.isSafeInteger)||
     openMs<=0||openMs%step||closeMs!==openMs+step-1||eventMs<openMs||
     arrivalMs<eventMs-1000||arrivalMs-eventMs>15000||arrivalMs>now||
     (closed?(arrivalMs<=closeMs||eventMs<=closeMs):(arrivalMs<openMs||eventMs>closeMs))||
     !(low>0&&low<=Math.min(open,close)&&high>=Math.max(open,close))||
     !(base>=0&&quote>=0&&buy>=0&&buy<=quote&&trades>=0))return null;
  return {time:openMs/1000,open,high,low,close,marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,
    marketOpenTimeMs:openMs,marketCloseTimeMs:closeMs,marketObservedAtMs:arrivalMs,
    marketTransport:historical?a[12]:WS,observedBuyQuote:closed&&quote>0?buy:null,
    observedTrades:closed?trades:null,volume:quote,quoteVolume:quote,rawVolCoin:base,trades,takerBuyVol:buy};
}

// REST contributes finalized history only. Cut at the boundary at request
// start, so a forming REST row cannot become "closed" by a slow response.
function packHistorical(rows, sym, tf, before, at, transport=REST) {
  const step=MS[tf];
  if(!step||!Array.isArray(rows)||rows.length>capFor(tf,sym)||rows.some(k=>!Array.isArray(k)||k.length!==12)||
     new Set(rows.map(k=>k[0])).size!==rows.length)return [];
  const packed=[];
  for(const k of rows){
    const [open,o,h,l,c,base,close,quote,trades,,buy]=k;
    if(!Number.isSafeInteger(open)||open>=before||open<before-capFor(tf,sym)*step)continue;
    const row=[open,close,at,at,num(o),num(h),num(l),num(c),num(base),num(quote),num(buy),trades,transport];
    if(!toRow(row,sym,tf,true,at))return [];
    packed.push(row);
  }
  return packed;
}
// Prepared public REST seed rows preserve their source; a ring recorder
// remains native WS. Re-stamp recovery time so replay never sees future imports.
function recoverPacked(p,sym,tf,received){
  const transport=p?.length===12?RECORDER:p?.length===13&&p[12]===REST?REST:null;
  if(!transport||!toRow(p,sym,tf,true,received))return null;
  const q=p.slice(0,12);q[2]=received;q[3]=received;q.push(transport);
  return q;
}
function createPaperUsdmStream({read,write,historyFetch,archiveFetch,backupRead,backupFrames=[],storageKey=KEY,recordedTfs=['1m','5m','15m'],warmTfs=['5m'],now=Date.now,makeSocket,onLog=()=>{}}={}){
  let activeSymbols=[],reentryWarmSymbols=[],managedSymbols=[],warmBusy=false,warmCursor=0,warmPriority=[],restUntil=0,historyStatus=historyFetch?'IDLE':'OFF';
  const frames=recordedTfs.filter(tf=>Object.hasOwn(MS,tf));
  const warmFrames=[...new Set(warmTfs)].filter(tf=>frames.includes(tf));
  const providesFullHistory=warmFrames.length>1;
  const needed=(sym,tf)=>tf==='1m'&&sym!=='BTCUSDT'&&reentryWarmSymbols.includes(sym)?80:providesFullHistory?minClosed(sym,tf):HISTORY_REQUIRED;
  const warmDepth=(sym,tf)=>providesFullHistory&&CYCLE_DEPTH[tf]?CYCLE_DEPTH[tf]:needed(sym,tf);
  const hydrating=new Map(), hydrationQueue=new Map(), nextWarm=new Map(), nextBackup=new Map();
  let hydrationInFlight=0;
  let archiveBusy=false, archiveRestored=0, archiveStatus=archiveFetch?'IDLE':'OFF';
  const nextArchive=new Map(), nextFrameBackup=new Map();
  let frameBackupBusy=false, frameBackupRestored=0;
  let backupBusy=false, backupRestored=0, backupPriorityRestored=0, backupPriorities=[];
  let symbols=[], wanted=new Set(), streamsKey='', socket=null,nextConnect=0,lastEvent=0,startAt=0,lastFlush=0;
  let flushInFlight=null,forcedDrainInFlight=null, flushFailures=0, flushDropped=0,lastFlushAck=null,lastFlushError=null;
  let flushLimit=128, flushConsecutiveFailures=0,flushSuccesses=0,flushRetryAt=0,flushBatchScope='ROOT',lastWriteDurationMs=null,acknowledgedSlots=0;
  let subscriptionNonce=1, subscribed=new Set();
  let nativeCount=0;
  const recentlyNative=new Map();
  let state='WAITING_SYMBOLS', reconnects=0;
  const states=new Map(), dirty=new Map();
  const create=makeSocket || (typeof WebSocket==='function' ? (url=>new WebSocket(url)) : null);
  function store(sym,tf){
    const key=sym+':'+tf;
    if(!states.has(key))states.set(key,{closed:new Map(),current:null});
    return states.get(key);
  }
  function remember(sym,tf,p,persist){
    const st=store(sym,tf), old=st.closed.get(p[0]);
    // Preserve WS closes over history, including when a REST request races
    // a final WS event. An existing REST record can be upgraded to WS.
    if(old && (old.length===12||p.length!==12))return;
    st.closed.set(p[0],p);
    while(st.closed.size>capFor(tf,sym))st.closed.delete(Math.min(...st.closed.keys()));
    if(persist&&st.closed.has(p[0])){
      const slot=Math.floor(p[0]/MS[tf])%capFor(tf,sym);
      dirty.set(sym+'/'+tf+'/'+(tf==='5m'&&sym!=='BTCUSDT'?'ring144_'+slot:CYCLE_DEPTH[tf]?'cycle'+CYCLE_DEPTH[tf]+'_'+slot:slot),p);
    }
  }
  function nativeClose(sym,tf,start,at){
    return toRow(states.get(sym+':'+tf)?.closed.get(start),sym,tf,true,at);
  }
  function repairedClose(sym,tf,start,at){
    if(!CHILD[tf])return null;
    if(start%MS[tf]||start+MS[tf]>at)return null;
    const child=CHILD[tf];
    if(tf==='5m'&&!states.get(sym+':1m')?.closed.size)return null;
    // Compose only complete, aligned child closes for the exact contract.
    // A 5m child may itself be proven by five exact closed 1m candles.
    const slice=[];
    for(let offset=0;offset<MS[tf];offset+=MS[child]){
      const row=closedRow(sym,child,start+offset,at);
      if(!row)return null;
      slice.push(row);
    }
    const sum=k=>slice.reduce((n,b)=>n+b[k],0);
    const volume=sum('volume'), buy=sum('takerBuyVol'), trades=sum('observedTrades');
    if(!Number.isSafeInteger(trades)||!Number.isFinite(volume)||!Number.isFinite(buy)||buy>volume)return null;
    return {
      time:start/1000,open:slice[0].open,high:Math.max(...slice.map(b=>b.high)),
      low:Math.min(...slice.map(b=>b.low)),close:slice.at(-1).close,
      marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,marketTransport:tf==='15m'?AGG15:tf==='5m'?AGG:AGG_MACRO,
      marketOpenTimeMs:start,marketCloseTimeMs:start+MS[tf]-1,
      marketObservedAtMs:Math.max(...slice.map(b=>b.marketObservedAtMs)),
      volume,quoteVolume:volume,rawVolCoin:sum('rawVolCoin'),trades,takerBuyVol:buy,
      observedTrades:trades,observedBuyQuote:volume>0?buy:null
    };
  }
  function closedRow(sym,tf,t,at){
    return nativeClose(sym,tf,t,at)||repairedClose(sym,tf,t,at);
  }
  function closedCount(sym,tf,at=now()){
    return closedWindow(sym,tf,capFor(tf,sym),at).length;
  }
  // The independent recorder only supplies closed native bars. It cannot
  // synthesize a mark, authorize a setup or make a gap look continuous.
  async function recoverBackup(prioritySymbols=[]){
    // Prioritize only the existing native roster. Ranking/entry is owned by
    // the Super Panel; this only reorders the same bounded background reads.
    backupPriorities=[...new Set(prioritySymbols.filter(s=>activeSymbols.includes(s)))].slice(0,5);
    if(!backupRead||backupBusy)return;
    const eligible=(s,at)=>activeSymbols.includes(s)&&!hydrating.has(s)&&at>=(nextBackup.get(s)??0)&&
      closedCount(s,BOOT_TF,at)<HISTORY_REQUIRED;
    const at=now(), pending=new Set(activeSymbols.filter(s=>eligible(s,at)));
    if(!pending.size)return;
    backupBusy=true;
    try{
      while(pending.size){
        const current=now(), priority=backupPriorities;
        const batch=[...new Set([...priority,...pending])].filter(s=>pending.has(s)).slice(0,5);
        for(const s of batch)pending.delete(s);
        await Promise.all(batch.filter(s=>eligible(s,current)).map(async sym=>{
          nextBackup.set(sym,now()+60000);
          try{
            const snapshots=await backupRead(sym,BOOT_TF,HISTORY_REQUIRED);
            if(!wanted.has(sym)||!Array.isArray(snapshots))return;
            const received=now(), step=MS[BOOT_TF], end=Math.floor(received/step)*step;
            for(const snapshot of snapshots){
              for(const p of Object.values(snapshot||{})){
                const q=recoverPacked(p,sym,BOOT_TF,received);
                if(!q||p[0]<end-capFor(BOOT_TF,sym)*step||p[0]>=end)continue;
                if(!states.get(sym+':'+BOOT_TF)?.closed.has(p[0])){
                  // Journal the time the executor actually acquired this bar;
                  // historical replay must not see it before recovery.
                  remember(sym,BOOT_TF,q,true);backupRestored++;
                  if(priority.includes(sym))backupPriorityRestored++;
                }
              }
            }
          }catch{onLog('backup_history_unavailable');}
        }));
      }
    }finally{backupBusy=false;}
  }
  async function recoverFrameBackup(prioritySymbols=warmPriority){
    if(!backupRead||frameBackupBusy||!backupFrames.length)return;
    const at=now(), order=[...new Set([...managedSymbols,...reentryWarmSymbols,
      ...prioritySymbols.filter(s=>activeSymbols.includes(s)),...activeSymbols])];
    // Restore the usable trading/conduction history, not just a small
    // recent tail. Positions already in the ledger stay protected even
    // after leaving the native shortlist. No change to entry eligibility.
    const depth=(sym,tf)=>tf==='1m'?needed(sym,tf):tf==='5m'&&frames.includes('15m')&&
      closedCount(sym,'5m',at)>=HISTORY_REQUIRED&&closedCount(sym,'15m',at)<needed(sym,'15m')?
      Math.min(3*needed(sym,'15m'),capFor('5m',sym)):tf==='15m'?Math.min(needed(sym,tf),capFor(tf,sym)):
      tf==='1h'?24:tf==='4h'?20:tf==='1d'?2:0;
    const eligible=order.filter(sym=>wanted.has(sym)).flatMap(sym=>backupFrames.filter(tf=>frames.includes(tf)&&depth(sym,tf)&&
      !hydrating.has(sym)&&at>=(nextFrameBackup.get(sym+':'+tf)??0)&&closedCount(sym,tf,at)<depth(sym,tf))
      .map(tf=>({sym,tf})));
    // Give the 1m execution/management tape its own share of the existing
    // six-job budget; unrelated macro hydration cannot consume all six.
    // Retain at least two slots for other TFs when both are pending.
    const micro=eligible.filter(j=>j.tf==='1m'),other=eligible.filter(j=>j.tf!=='1m');
    const jobs=[...new Set([...micro.slice(0,4),...other.slice(0,2),...eligible])].slice(0,6);
    if(!jobs.length)return;
    frameBackupBusy=true;
    try{
      await Promise.all(jobs.map(async({sym,tf})=>{
        const urgent=managedSymbols.includes(sym)||reentryWarmSymbols.includes(sym)||prioritySymbols.includes(sym);
        nextFrameBackup.set(sym+':'+tf,at+(tf==='1m'?(urgent?1:3):tf==='4h'?30:10)*60000);
        try{
          const snapshots=await backupRead(sym,tf,depth(sym,tf)),received=now();
          if(!wanted.has(sym)||!Array.isArray(snapshots))return;
          const end=Math.floor(received/MS[tf])*MS[tf];
          for(const snapshot of snapshots)for(const p of Object.values(snapshot||{})){
            const q=recoverPacked(p,sym,tf,received);
            if(!q||p[0]<end-capFor(tf,sym)*MS[tf]||p[0]>=end)continue;
            if(!states.get(sym+':'+tf)?.closed.has(p[0])){
              remember(sym,tf,q,true);frameBackupRestored++;
            }
          }
        }catch{onLog('frame_backup_unavailable');}
      }));
    }finally{frameBackupBusy=false;}
  }
  async function recoverArchive(prioritySymbols=[]){
    if(!archiveFetch||archiveBusy)return;
    const at=now(), cutoff=Math.floor(at/MS['1d'])*MS['1d'];
    const missingPublished=(s,tf)=>{
      const width=MS[tf],current=Math.floor(at/width)*width;
      // Never repeatedly download old archives just because an *intraday*
      // row is missing. Only request the part of the needed window ending
      // before today's UTC boundary.
      for(let t=cutoff-width;t>=current-warmDepth(s,tf)*width;t-=width)
        if(!closedRow(s,tf,t,at))return true;
      return false;
    };
    const eligible=s=>wanted.has(s)&&!hydrating.has(s)&&at>=(nextArchive.get(s)??0)&&
      MACRO_FRAMES.some(tf=>frames.includes(tf)&&missingPublished(s,tf));
    const order=[...new Set([...managedSymbols,...prioritySymbols.filter(s=>activeSymbols.includes(s)),...activeSymbols])];
    const batch=order.filter(eligible).slice(0,3);
    if(!batch.length)return;
    archiveBusy=true;archiveStatus='LOADING';
    try{
      await Promise.all(batch.map(async sym=>{
        const started=now(), until=Math.floor(started/MS['1d'])*MS['1d'];
        // The archive only covers completed UTC days. Recheck missing days
        // periodically; avoid repeated downloads in every trading cycle.
        nextArchive.set(sym,started+120*60000);
        try{
          // At most 13 missing published days per coin/pass, prioritising
          // recent gaps before older macro history. Do not re-download days
          // where all requested closed intervals are already present.
          const days=new Set();
          for(const tf of MACRO_FRAMES.filter(t=>frames.includes(t))){
            const width=MS[tf],current=Math.floor(started/width)*width;
            for(let t=until-width;t>=current-warmDepth(sym,tf)*width;t-=width)
              if(!closedRow(sym,tf,t,started))days.add(Math.floor(t/MS['1d'])*MS['1d']);
          }
          const requestedDays=[...days].sort((a,b)=>b-a).slice(0,13);
          const data=await archiveFetch(sym,started,{days:requestedDays}),received=now();
          if(!wanted.has(sym))return;
          let count=0;
          for(const tf of MACRO_FRAMES.filter(t=>frames.includes(t))){
            const before=Math.floor(received/MS[tf])*MS[tf], floor=before-capFor(tf,sym)*MS[tf];
            const rows=(Array.isArray(data?.[tf])?data[tf]:[]).filter(k=>Array.isArray(k)&&k[0]>=floor&&k[0]<until);
            for(const p of packHistorical(rows,sym,tf,before,received,tf==='1h'?ARCHIVE:ARCHIVE_AGG)){
              // Preserve live and REST bars. Historical archive is evidence
              // only for closed intervals, never a current execution price.
              if(!states.get(sym+':'+tf)?.closed.has(p[0])){remember(sym,tf,p,true);count++;}
            }
          }
          archiveRestored+=count;
          if(count>0&&[...days].length>requestedDays.length)nextArchive.set(sym,received+10*60000);
        }catch{onLog('public_archive_unavailable');}
      }));
      archiveStatus=archiveRestored?'RECEIVED_PUBLISHED_DAYS':'NO_PUBLISHED_ROWS';
    }finally{archiveBusy=false;}
  }
  async function prewarm(prioritySymbols=[]){
    // Priority is only I/O scheduling of the original native candidates.
    // Retain the existing limit, source rules and round-robin for the rest.
    warmPriority=[...new Set(prioritySymbols.filter(s=>activeSymbols.includes(s)))].slice(0,10);
    void recoverArchive(warmPriority);
    void recoverFrameBackup(warmPriority);
    if(!historyFetch||warmBusy||now()<restUntil)return;
    warmBusy=true;
    try{
      const tasks=warmFrames.flatMap(tf=>[...new Set([...activeSymbols,...(tf==='1m'?reentryWarmSymbols:[])])].map(sym=>({sym,tf})));
      const taskKey=t=>t.sym+':'+t.tf;
      let sent=0,urgentSent=0;
      const tried=new Set(),hydratingAtStart=new Set(hydrating.keys());
      async function runTask({sym,tf}){
        const at=now();
        if(at<restUntil||(!activeSymbols.includes(sym)&&!(tf==='1m'&&reentryWarmSymbols.includes(sym)))||
          (hydratingAtStart.has(sym)||hydrating.has(sym))||at<(nextWarm.get(sym+':'+tf)??0)||closedCount(sym,tf,at)>=warmDepth(sym,tf))return false;
        sent++;
        nextWarm.set(sym+':'+tf,at+WARM_RETRY_MS);
        const before=Math.floor(at/MS[tf])*MS[tf], limit=tf==='1m'&&sym!=='BTCUSDT'?(reentryWarmSymbols.includes(sym)?82:CAP):tf==='5m'&&sym!=='BTCUSDT'?CAP:capFor(tf,sym);
        try{
          const response=await historyFetch(sym,tf,before-1,limit);
          const stamped=now();
          if(!response.ok){
            historyStatus='HTTP_'+response.status;
            if(response.status===451||response.status===403)restUntil=Infinity;
            else if(response.status===418||response.status===429){
              const raw=response.headers?.get?.('retry-after')||'';
              const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-stamped;
              restUntil=stamped+Math.max(WARM_RETRY_MS,Number.isFinite(retry)?retry:0);
            }
            return true;
          }
          const rows=packHistorical(await response.json(),sym,tf,before,stamped);
          if(wanted.has(sym))for(const p of rows)remember(sym,tf,p,true);
          historyStatus=rows.length?'RECEIVING':'NO_VALID_HISTORY';
        }catch{historyStatus='UNAVAILABLE';}
        return true;
      }
      // For an actual shortlist, warm 1m reversal, 5m entry and 15m
      // structure of existing candidates before filling background gaps.
      // Prioritize active reentry watches when there is a candidate set.
      // At most 15 requests are reserved; at least 20 can serve the rest.
      if(warmPriority.length){
        const urgent=[...reentryWarmSymbols.filter(()=>warmFrames.includes('1m')).map(sym=>({sym,tf:'1m'})),
          ...warmPriority.flatMap(sym=>['1m','5m','15m'].filter(tf=>warmFrames.includes(tf)).map(tf=>({sym,tf})))];
        for(const task of urgent){
          if(urgentSent>=15||now()<restUntil)break;
          const key=taskKey(task);if(tried.has(key))continue;
          tried.add(key);if(await runTask(task))urgentSent++;
        }
      }
      const start=tasks.length?warmCursor%tasks.length:0;
      for(let i=0;i<tasks.length&&sent<MAX_NATIVE_SYMBOLS;i++){
        if(now()<restUntil)break;
        const task=tasks[(start+i)%tasks.length];
        warmCursor=(start+i+1)%tasks.length;
        if(tried.has(taskKey(task)))continue;
        await runTask(task);
      }
    }finally{warmBusy=false;}
  }
  function receive(data){
    const packet=decode(data,now());
    if(!packet||!wanted.has(packet.sym)||!frames.includes(packet.tf))return false;
    lastEvent=now(); state='RECEIVING';
    const st=store(packet.sym,packet.tf),p=packet.packed;
    if(packet.closed){
      remember(packet.sym,packet.tf,p,true);
      if(st.current?.[0]<=p[0])st.current=null;
    }else if(!st.closed.has(p[0])&&(!st.current||p[0]>st.current[0]||(p[0]===st.current[0]&&p[2]>=st.current[2]))){
      st.current=p;
    }
    return true;
  }
  async function hydrate(sym,token){
    try {
      const old=await read?.(storageKey+'/'+sym);
      if(hydrating.get(sym)!==token||!wanted.has(sym))return;
      const at=now();
      for(const tf of frames){
        const step=MS[tf];
        for(const p of Object.values(old?.[tf]||{})){
          if(toRow(p,sym,tf,true,at)&&p[0]>=Math.floor(at/step)*step-capFor(tf,sym)*step){
            remember(sym,tf,p,false);
          }
        }
      }
    }catch { onLog('persisted_history_unavailable'); }
    finally{if(hydrating.get(sym)===token)hydrating.delete(sym);}
  }
  // One shared queue across roster changes. Open positions and active watches
  // warm first; same five-reader budget, with no new history or eligibility.
  function pumpHydration(){
    while(hydrationInFlight<5&&hydrationQueue.size){
      const order=[...new Set([...managedSymbols,...reentryWarmSymbols,...activeSymbols,...hydrationQueue.keys()])];
      const sym=order.find(s=>hydrationQueue.has(s));
      if(!sym)break;
      const token=hydrationQueue.get(sym);hydrationQueue.delete(sym);
      if(!wanted.has(sym)||hydrating.get(sym)!==token)continue;
      hydrationInFlight++;
      void hydrate(sym,token).finally(()=>{hydrationInFlight--;pumpHydration();});
    }
  }
  function disconnect(){
    const ws=socket;socket=null;subscribed=new Set();
    if(ws)try{ws.close();}catch{}
  }
  const names = list=>list.flatMap(s=>frames.map(t=>s.toLowerCase()+'@kline_'+t));
  function reconcileSubscriptions(ws){
    if(socket!==ws||ws.readyState!==1)return;
    const outgoing=[...subscribed].filter(s=>!wanted.has(s));
    const incoming=[...wanted].filter(s=>!subscribed.has(s));
    try{
      for(const [method,items] of [['UNSUBSCRIBE',outgoing],['SUBSCRIBE',incoming]]){
        if(items.length)ws.send(JSON.stringify({method,params:names(items),id:subscriptionNonce++}));
      }
      subscribed=new Set(wanted);
    }catch{disconnect();state='SUBSCRIPTION_ERROR';nextConnect=now()+30000;}
  }
  function tick(){
    const at=now();
    if(!create){state='WS_UNAVAILABLE';return;}
    if(!symbols.length)return;
    if(socket&&at-Math.max(startAt,lastEvent)>30000){
      disconnect();state='STALE';nextConnect=at+30000;
    }
    if(socket||at<nextConnect)return;
    nextConnect=at+30000;startAt=at;state='CONNECTING';
    try {
      const ws=create(HOST+names(symbols).join('/'));
      socket=ws;subscribed=new Set(symbols);reconnects++;
      ws.addEventListener('open',()=>{
        if(socket!==ws)return;
        state='OPEN';
        reconcileSubscriptions(ws);
      });
      ws.addEventListener('message',ev=>{if(socket===ws&&typeof ev.data==='string')receive(ev.data);});
      ws.addEventListener('error',()=>{if(socket===ws){state='CONNECTION_ERROR';disconnect();nextConnect=now()+120000;}});
      ws.addEventListener('close',()=>{if(socket===ws){socket=null;subscribed=new Set();state='DISCONNECTED';nextConnect=now()+30000;}});
    }catch{state='CONNECTION_ERROR';nextConnect=at+120000;}
  }
  function updateSymbols(next,pins=[],reentryPins=[]){
    const pinned=[...new Set(pins.filter(symbolOk))];
    const active=[...new Set((next||[]).filter(symbolOk))].slice(0,MAX_NATIVE_SYMBOLS);
    const at=now();
    nativeCount=active.length; activeSymbols=active;
    for(const [sym,stamp] of recentlyNative) if(at-stamp>=KEEP_RECENT_MS) recentlyNative.delete(sym);
    for(const sym of active) { recentlyNative.delete(sym); recentlyNative.set(sym,at); }
    while(recentlyNative.size>MAX_SYMBOLS) recentlyNative.delete(recentlyNative.keys().next().value);
    const activeSet=new Set([...active,...pinned].slice(0,MAX_SYMBOLS));
    managedSymbols=pinned.filter(s=>activeSet.has(s)&&!reentryPins.includes(s));
    // Extra minute history only for protected, unexpired watches already pinned.
    // It does not affect native universe, ranking, entries or the shared request cap.
    reentryWarmSymbols=[...new Set(reentryPins.filter(sym=>pinned.includes(sym)&&activeSet.has(sym)))];
    const retained=[...recentlyNative.keys()].reverse().filter(sym=>!activeSet.has(sym))
      .slice(0,MAX_SYMBOLS-activeSet.size);
    const list=[...activeSet,...retained].sort();
    const fingerprint=list.join(',');
    if(fingerprint===streamsKey){tick();return;}
    const prev=wanted;
    streamsKey=fingerprint;symbols=list;wanted=new Set(list);
    // Cache reads begin in existing native panel activity order, not alphabetic.
    const incoming=[...pinned,...active,...retained].filter((s,i,a)=>wanted.has(s)&&!prev.has(s)&&a.indexOf(s)===i);
    for(const key of states.keys())if(!wanted.has(key.split(':')[0]))states.delete(key);
    if(socket&&!list.length)disconnect();
    // During CONNECTING, keep the handshake. The open callback applies the
    // difference from its original URL to the most recent native/pinned set.
    else if(socket?.readyState===1)reconcileSubscriptions(socket);
    for(const sym of prev)if(!wanted.has(sym)){hydrating.delete(sym);hydrationQueue.delete(sym);for(const tf of frames)nextWarm.delete(sym+':'+tf);nextBackup.delete(sym);nextArchive.delete(sym);for(const tf of frames)nextFrameBackup.delete(sym+':'+tf);}
    tick();
    // Mark the entire batch before starting asynchronous reads.
    for(const sym of incoming){const token={};hydrating.set(sym,token);hydrationQueue.set(sym,token);}
    pumpHydration();
  }
  function window(sym,tf,limit,at=now()){
    const step=MS[tf], st=states.get(sym+':'+tf);
    if(!step||!st?.current||!wanted.has(sym))return [];
    const open=Math.floor(at/step)*step;
    const cur=st.current;
    if(cur[0]!==open||at-cur[3]>(tf==='1m'?14000:38000))return [];
    const live=toRow(cur,sym,tf,false,at);
    if(!live)return [];
    return [...closedWindow(sym,tf,Math.max(0,limit-1),at),live];
  }
  // Observation can use final bars even between live mark packets. The
  // execution window above still requires exactly the same fresh WS mark.
  function closedWindow(sym,tf,limit,at=now()){
    const step=MS[tf];
    if(!step||!wanted.has(sym)||!Number.isSafeInteger(at))return [];
    const open=Math.floor(at/step)*step, contiguous=[];
    for(let t=open-step;contiguous.length<Math.min(capFor(tf,sym),Math.max(0,limit));t-=step){
      const row=closedRow(sym,tf,t,at);
      if(!row)break;
      contiguous.push(row);
    }
    return contiguous.reverse();
  }
  // Surf combines final bars from two frames before it checks continuity.
  // Keep this separate from the fresh, gap-free windows used for entry and tape.
  function availableClosedBars(sym,tf,limit,at=now()){
    if((tf!=='1m'&&tf!=='5m'&&tf!=='15m')||!wanted.has(sym)||!Number.isSafeInteger(at)||!Number.isSafeInteger(limit)||limit<=0)return [];
    const step=MS[tf], open=Math.floor(at/step)*step, rows=[];
    for(let i=1;i<=Math.min(capFor(tf,sym),limit);i++){
      const row=tf==='15m'||tf==='1m'?nativeClose(sym,tf,open-i*step,at):closedRow(sym,tf,open-i*step,at);
      if(row)rows.push(row);
    }
    return rows.reverse();
  }
  function classifyWriteError(error){
    const m=String(error?.message||'').match(/\bHTTP\s+([1-5]\d{2})\b/);
    const status=Number(error?.status);
    if(Number.isInteger(status)&&status>=100&&status<=599)return 'HTTP_'+status;
    if(m)return 'HTTP_'+m[1];
    if(error?.name==='TimeoutError'||/\bTIMEOUT\b/.test(String(error?.message||'')))return 'TIMEOUT';
    return 'NETWORK_OR_RESPONSE';
  }
  function selectWriteBatch(){
    const entries=[...dirty], at=now();
    const pin=new Set([...managedSymbols,...reentryWarmSymbols,...warmPriority]);
    // Fresh native minute closes of monitored symbols get bounded priority
    // even during recovery bursts. Leave a quarter of each batch for oldest
    // dirty slots so earlier history cannot starve.
    const urgent=entries.filter(([k,p])=>p.length===12&&k.split('/')[1]==='1m'&&
      (pin.has(k.split('/')[0])||p[1]>=at-5*60000));
    const ordered=[...new Map([...urgent.slice(0,Math.floor(flushLimit*.75)),...entries]).entries()];
    const scoped=flushConsecutiveFailures>=2||flushLimit<=MIN_FLUSH_BATCH;
    if(!scoped)return {batch:new Map(ordered.slice(0,flushLimit)),path:storageKey,scope:'ROOT'};
    const prefix=ordered[0][0].split('/').slice(0,2).join('/')+'/';
    return {batch:new Map(ordered.filter(([key])=>key.startsWith(prefix)).slice(0,flushLimit)),
      path:storageKey+'/'+prefix.slice(0,-1),prefix,scope:'SYMBOL_TF'};
  }
  async function writeBatch(){
    const {batch,path,prefix,scope}=selectWriteBatch(),started=now();
    flushBatchScope=scope;
    try{
      const payload=Object.fromEntries([...batch].map(([k,v])=>[prefix?k.slice(prefix.length):k,v]));
      await write(path,payload);
      for(const [key,value] of batch)if(dirty.get(key)===value)dirty.delete(key);
      acknowledgedSlots+=batch.size;
      lastFlushAck=now();lastFlushError=null;flushRetryAt=0;
      flushConsecutiveFailures=0;
      if(++flushSuccesses>=3){flushLimit=Math.min(FLUSH_BATCH_LIMIT,flushLimit*2);flushSuccesses=0;}
      return true;
    }catch(error){
      lastFlushError=classifyWriteError(error);flushFailures++;flushConsecutiveFailures++;flushSuccesses=0;
      if(lastFlushError==='TIMEOUT'||lastFlushError==='HTTP_413'||lastFlushError==='NETWORK_OR_RESPONSE'||/^HTTP_5/.test(lastFlushError))
        flushLimit=Math.max(MIN_FLUSH_BATCH,Math.floor(flushLimit/2));
      flushRetryAt=now()+Math.min(60000,5000*2**Math.min(4,flushConsecutiveFailures-1));
      onLog('closed_history_write_failed:'+lastFlushError+' batch='+batch.size+' scope='+scope);
      return false;
    }finally{
      lastWriteDurationMs=Math.max(0,now()-started);
      // Retain slots until ACK, including the ambiguous timeout case.
      while(dirty.size>MAX_SYMBOLS*frames.reduce((n,tf)=>n+capFor(tf,'BTCUSDT'),0)){
        dirty.delete(dirty.keys().next().value);flushDropped++;
      }
    }
  }
  function reportFlush(){return {pending:dirty.size,dropped:flushDropped,lastAckAt:lastFlushAck,lastError:lastFlushError};}
  async function drainWrites(limit,maxMs){
    const started=now();
    for(let i=0;i<limit&&dirty.size&&(i===0||now()-started<maxMs);i++){
      if(!await writeBatch())break;
    }
  }
  async function flush(force=false){
    if(!write)return reportFlush();
    if(!force){
      const at=now();
      if(forcedDrainInFlight||flushInFlight||!dirty.size||at-lastFlush<10000||at<flushRetryAt)return reportFlush();
      lastFlush=at;
      const job=drainWrites(NORMAL_BATCH_LIMIT,15000);flushInFlight=job;
      try{await job;}finally{if(flushInFlight===job)flushInFlight=null;}
      return reportFlush();
    }
    // Wait for the active writer before draining the remaining slots.
    // Concurrent close callers join the same force drain, never another writer.
    if(forcedDrainInFlight)return forcedDrainInFlight;
    const forceJob=(async()=>{
      if(flushInFlight){const active=flushInFlight;await active;if(flushInFlight===active)flushInFlight=null;}
      if(dirty.size){
        const job=drainWrites(SHUTDOWN_BATCH_LIMIT,100000);flushInFlight=job;
        try{await job;}finally{if(flushInFlight===job)flushInFlight=null;}
      }
      return reportFlush();
    })();
    forcedDrainInFlight=forceJob;
    try{return await forceJob;}finally{if(forcedDrainInFlight===forceJob)forcedDrainInFlight=null;}
  }
  // Only the recorder uses this: promote native minute receipts of the
  // existing active/pinned contracts. Do not create marks or fill gaps.
  function promoteNativeMinuteHistory(sym,rows){
    if(!frames.includes('1m')||!wanted.has(sym)||hydrating.has(sym)||!Array.isArray(rows)||rows.length>MINUTE_CAP||
      (!activeSymbols.includes(sym)&&!managedSymbols.includes(sym)&&!reentryWarmSymbols.includes(sym)))return 0;
    const at=now(),end=Math.floor(at/MS['1m'])*MS['1m'];
    let added=0;
    for(const p of rows){
      if(p?.length!==12||!toRow(p,sym,'1m',true,at)||p[0]<end-MINUTE_CAP*MS['1m']||p[0]>=end||states.get(sym+':1m')?.closed.get(p[0])?.length===12)continue;
      remember(sym,'1m',p.slice(),true);added++;
    }
    return added;
  }
  function status(){
    let ready=0,observed=0;
    for(const sym of symbols)for(const tf of frames){
      const ys=window(sym,tf,40);
      if(ys.length)observed++;
      if(ys.length>=40)ready++;
    }
    const at=now(),minute=Math.floor(at/MS['1m'])*MS['1m'];
    const microPriority=[...new Set([...managedSymbols,...reentryWarmSymbols,...warmPriority])].slice(0,20).map(sym=>{
      const count=closedCount(sym,'1m',at),required=needed(sym,'1m');
      const latest=states.get(sym+':1m')?.closed;
      const received=latest?.size?Math.max(...latest.keys()):null;
      return {symbol:sym,contiguousClosed:count,required,latestClosedOpenMs:received,
        firstMissingOpenMs:count<required?minute-(count+1)*MS['1m']:null,liveReady:window(sym,'1m',1,at).length===1};
    });
    return {state,observedAt:at,trackedSymbols:symbols.length,nativeSymbols:nativeCount,retainedSymbols:symbols.length-nativeCount,observedWindows:observed,readyWindows:ready,
      lastEventAt:lastEvent||null, connections:reconnects, pendingWrites:dirty.size,
      persistence:{state:flushInFlight?'WRITING':dirty.size?'PENDING':'IDLE',pending:dirty.size,failures:flushFailures,
        dropped:flushDropped,lastAckAt:lastFlushAck,lastError:lastFlushError,
        acknowledgedSlots,adaptiveBatchLimit:flushLimit,consecutiveFailures:flushConsecutiveFailures,
        retryAt:flushRetryAt||null,lastWriteDurationMs,lastBatchScope:flushBatchScope,
        oldestReceiptAt:dirty.size?Math.min(...[...dirty.values()].map(p=>p[3])):null},reentryWarmSymbols:reentryWarmSymbols.length,
      historyPriority:{frames:warmFrames,prioritySymbols:warmPriority,policy:'MICRO_FIRST_BOUNDED_FAIR_BACKGROUND',maxPriorityRequests:15,maxRequests:MAX_NATIVE_SYMBOLS},
      historyByTf:Object.fromEntries(warmFrames.map(tf=>[tf,{
        ready:activeSymbols.filter(s=>closedCount(s,tf)>=needed(s,tf)).length,target:activeSymbols.length,
        requiredClosed:needed('',tf),btcRequiredClosed:needed('BTCUSDT',tf)
      }])),
      cycleHistoryByTf:Object.fromEntries(Object.entries(CYCLE_DEPTH).filter(([tf])=>frames.includes(tf)).map(([tf,requiredClosed])=>[tf,{ready:activeSymbols.filter(s=>closedCount(s,tf)>=requiredClosed).length,target:activeSymbols.length,requiredClosed}])),
      multiFrameBackup:{restored:frameBackupRestored,inFlight:frameBackupBusy,frames:backupFrames,
        managedSymbols:managedSymbols.length,requested15m:44,ring5m: FIVE_CAP,microPriority},
      archiveHistory:{status:archiveStatus,restored:archiveRestored,inFlight:archiveBusy,source:'BINANCE_USDM_PUBLIC_DAILY_ARCHIVE',throughClosedUtcDay:true},
      history5m:{rest:historyStatus,backupRestored,backupPriorityRestored,backupInFlight:backupBusy,restInFlight:warmBusy,hydrating:activeSymbols.filter(s=>hydrating.has(s)).length,
        hydrationInFlight,hydrationQueued:hydrationQueue.size,
        ready:activeSymbols.filter(s=>closedCount(s,BOOT_TF)>=HISTORY_REQUIRED).length,target:activeSymbols.length}};
  }
  return {updateSymbols,promoteNativeMinuteHistory,tick,prewarm,recoverBackup,recoverArchive,recoverFrameBackup,window,closedWindow,availableClosedBars,flush,status,close:disconnect};
}
module.exports={createPaperUsdmStream,decode,toRow,packHistorical};

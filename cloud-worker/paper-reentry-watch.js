'use strict';
const MIN=60000, WATCH_MS=30*MIN, WATCH_V2_MS=60*MIN, FRESH_MS=3*MIN;
const {eventAt}=require('../js/strategy/wyckoff-candle-events');
const duration=w=>w?.version===2?WATCH_V2_MS:WATCH_MS;
const WS='BINANCE_USDM_PUBLIC_WS';
const FINAL_TRANSPORTS=new Set([WS,'BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS']);
const positive=x=>Number.isFinite(x)&&x>0;
const validSymbol=x=>typeof x==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(x);

// Record the actual structural level that ended a profitable surf. This
// observes subsequent acceptance, but cannot veto an original setup until
// a representative replay cohort validates that policy.
function surfExitEvidence(position,record,exit,reason){
 const t=position?.structuralSurf,closedMs=record?.closedAt;
 const tf=position?.paperSurfTrailVersion===3?t?.tf:'15m';
 const frame=tf==='15m'?15*MIN:tf==='1h'?60*MIN:0;
 if(reason!=='STOP ESTRUTURAL SURF'||position?.source!=='PAPER_CLOUD'||position.side!=='LONG'||!position.legacyPaperReceipt||
   position.paperStructuralSurfVersion!==2||!validSymbol(position.symbol)||!record?.id||!Number.isSafeInteger(closedMs)||
   !frame||![t?.pivot,t?.stop,exit].every(positive)||!(exit<=t.stop&&t.stop<t.pivot)||
   ![t.pivotAt,t.confirmedAt,t.appliedAt].every(Number.isSafeInteger)||t.pivotAt%frame!==0||t.confirmedAt%frame!==0||
   !(t.pivotAt<t.confirmedAt&&t.confirmedAt<=t.appliedAt&&t.appliedAt<=closedMs))return null;
 return {kind:tf==='1h'?'SURF_1H_FLOOR':'SURF_15M_FLOOR',sourceTf:tf,symbol:position.symbol,closedMs,
   sourcePositionId:String(record.id),floor:t.pivot,pivotAt:t.pivotAt,confirmedAt:t.confirmedAt};
}
function inspectSurfReentry(evidence,{symbol,now,price,stream}={}){
 if(!['SURF_15M_FLOOR','SURF_1H_FLOOR'].includes(evidence?.kind)||evidence.symbol!==symbol||!Number.isSafeInteger(now)||
    !Number.isSafeInteger(evidence.closedMs)||now<evidence.closedMs||now-evidence.closedMs>=WATCH_V2_MS||!positive(evidence.floor)||!positive(price))return null;
 const out={mode:'SHADOW_ONLY',...evidence,checkedAt:now,price};
 if(evidence.kind==='SURF_1H_FLOOR')return {...out,state:'TRACKED_1H_FLOOR_NO_5M_INFERENCE'};
 const {confirmed}=require('./paper-agent-context');
 const bars=confirmed(stream?.closedWindow?.(symbol,'5m',13,now)||[],symbol,'5m',now).filter(b=>b.marketOpenTimeMs>=evidence.closedMs);
 const floor=evidence.floor,historyComplete=bars[0]?.marketOpenTimeMs===Math.ceil(evidence.closedMs/(5*MIN))*5*MIN;
 const last=bars.at(-1),state={...out,lastClose:last?.close??null,historyComplete};
 if(!last)return {...state,state:'WAIT_POST_EXIT_5M'};
 if(!bars.some(b=>b.close<floor))return {...state,state:historyComplete?'NO_CONFIRMED_FLOOR_LOSS':'WAIT_POST_EXIT_5M'};
 const lastAt=last.marketCloseTimeMs+1;
 if(last.close>=floor&&price>=floor)return {...state,state:'ACCEPTED_ORIGINAL_FLOOR_5M',acceptedAt:lastAt,acceptedLevel:floor};
 const a=bars.at(-3),test=bars.at(-2);
 if(a&&test&&test.low<a.low&&last.low>test.low&&last.close>test.high&&last.close>last.open&&price>=test.high)
   return {...state,state:'ACCEPTED_NEW_DEFENDED_BASE_5M',acceptedAt:lastAt,acceptedLevel:test.high,defendedLow:test.low};
 return {...state,state:'NO_FRESH_STRUCTURE_5M'};
}

function openWatch(position, record, exit, reason) {
  const shadow=position?.paperMacroSurf?.shadow;
  const wave=shadow?.symbol===position?.symbol&&shadow?.now<=record?.closedAt?
    {previousWave:{tf:shadow.tf,state:shadow.state,at:shadow.now}}:{};
  // A true initial stop invalidates the old setup. Arm a distinct, bounded
  // recovery watch; no prior BE, positive P&L, or fixed cooldown shortcut.
  if(reason==='STOP LOSS'&&position?.paperStructuralSurfVersion===2&&
    position.source==='PAPER_CLOUD'&&position.side==='LONG'&&position.legacyPaperReceipt&&
    position.surfPresetVersion===2&&validSymbol(position.symbol)&&Number.isSafeInteger(record?.closedAt)&&record.id&&
    [position.entry,position.initialStop,exit].every(positive)&&position.initialStop<position.entry&&exit<=position.initialStop){
    return {version:2,kind:'HARD_STOP',id:String(record.id),symbol:position.symbol,side:'LONG',
      ...wave,closedMs:record.closedAt,floor:position.initialStop,level:position.entry};
  }
  // Called only after canonical Paper close. Do not infer from aggregate ROE,
  // which can be positive after a partial even when the residual exits at 0x0.
  if(reason!=='STOP 0x0 / ESCADA'||position?.source!=='PAPER_CLOUD'||
    position.side!=='LONG'||position.beLocked!==true||!position.legacyPaperReceipt||
    position.surfPresetVersion!==2||!validSymbol(position.symbol)||
    !Number.isSafeInteger(record?.closedAt)||!record.id||position.paperReentryFrom||
    ![position.entry,position.initialStop,position.stop,exit].every(positive)||
    position.initialStop>=position.entry||position.initialStop>=exit||
    (position.stop<position.entry && !(position.paperStructuralSurfVersion===2&&position.paperNetProtection?.source==='LIQ1_LEDGER_NET'&&position.paperNetProtection.price<=position.stop)))return null;
  return {version:position.paperStructuralSurfVersion===2?2:1,id:String(record.id),symbol:position.symbol,side:'LONG',
    ...wave,closedMs:record.closedAt,floor:position.initialStop,level:Math.max(position.entry,position.stop,exit)};
}
function tickRow(b,sym,t,now,closed){
  return b?.marketSource==='BINANCE_USDM'&&(closed?FINAL_TRANSPORTS.has(b.marketTransport):b.marketTransport===WS)&&b.marketSymbol===sym&&b.marketTf==='1m'&&
    b.marketOpenTimeMs===t&&b.marketCloseTimeMs===t+MIN-1&&Number.isSafeInteger(b.marketObservedAtMs)&&
    b.marketObservedAtMs<=now&&(closed?b.marketObservedAtMs>b.marketCloseTimeMs:now-b.marketObservedAtMs<=14000&&b.marketObservedAtMs>=t)&&
    [b.open,b.high,b.low,b.close].every(positive)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
}
function activeWatch(watch,symbol,now){
  return [1,2].includes(watch?.version)&&watch.side==='LONG'&&watch.symbol===symbol&&validSymbol(symbol)&&Boolean(watch.id)&&
    Number.isSafeInteger(now)&&Number.isSafeInteger(watch.closedMs)&&positive(watch.floor)&&positive(watch.level)&&
    watch.floor<watch.level&&now>=watch.closedMs&&now-watch.closedMs<duration(watch);
}
function activeReentrySymbols(records,now){
  return Object.keys(records||{}).filter(sym=>activeWatch(records[sym]?.watch,sym,now))
    .sort((a,b)=>records[b].watch.closedMs-records[a].watch.closedMs||a.localeCompare(b));
}
// Reconcile the unread side effect from canonical close truth. This deliberately
// does not replay P&L, learning, notifications or an opening.
function recoverClosedWatches(positions,records,now){
  const latest=new Map(), blocked=new Set();
  for(const row of Object.values(positions||{})){
    if(!validSymbol(row?.symbol)||!row.id)continue;
    if(row.status==='OPEN'||row.status==='CLOSING'){blocked.add(row.symbol);continue;}
    if(row.status!=='CLOSED'||!Number.isSafeInteger(row.closedAt)||row.closedAt>now)continue;
    const prior=latest.get(row.symbol);
    if(!prior||row.closedAt>prior.closedAt)latest.set(row.symbol,row);
    else if(row.closedAt===prior.closedAt&&row.id!==prior.id)blocked.add(row.symbol);
  }
  const out={};
  for(const [sym,row] of latest){
    const close=row.closeRecord, snap=close?.snapshot;
    if(blocked.has(sym)||row.legacy===true||row.source!=='PAPER_CLOUD'||row.side!=='LONG'||
      snap?.id!==row.id||snap.symbol!==sym||snap.source!==row.source||snap.side!==row.side||
      now-row.closedAt>=(snap?.paperStructuralSurfVersion===2?WATCH_V2_MS:WATCH_MS))continue;
    const watch=openWatch(snap,row,close.exit,close.reason);
    if(!watch)continue;
    const existing=records?.[sym];
    if(existing?.watch?.id===watch.id&&existing.watch.closedMs===watch.closedMs)continue;
    if(existing?.watch?.id!==watch.id&&(existing?.watch?.closedMs>watch.closedMs||
      Number(existing?.exitedAtSec)*1000>watch.closedMs))continue;
    out[sym]={...existing,exitedAtSec:Math.floor(row.closedAt/1000),prevEntry:snap.entry,side:snap.side,watch};
  }
  return out;
}
function inspectWatch(watch,symbol,rows,now){
  if(!activeWatch(watch,symbol,now))return null;
  const ctx={sourcePositionId:watch.id,closedMs:watch.closedMs,floor:watch.floor,level:watch.level};
  const state=(status,more)=>({...ctx,status,...more});
  const start=Math.ceil(watch.closedMs/MIN)*MIN, liveTime=Math.floor(now/MIN)*MIN;
  const bars=new Map((Array.isArray(rows)?rows:[]).map(b=>[b.marketOpenTimeMs,b]));
  const live=bars.get(liveTime);
  const liveOK=tickRow(live,symbol,liveTime,now,false);
  if(watch.kind==='HARD_STOP')return inspectHardStop(watch,symbol,bars,now,liveTime,live,liveOK,state);
  let lostAt=null;
  for(let t=start;t<liveTime;t+=MIN){
    const b=bars.get(t);
    if(!tickRow(b,symbol,t,now,true))return state('WAIT_USDM_1M');
    if(b.low<=watch.floor){
      if(watch.version===1)return state('STRUCTURE_LOST',{at:t+MIN});
      lostAt??=t+MIN;
    }
  }
  if(liveOK && live.low<=watch.floor && liveTime>=start){
    if(watch.version===1)return state('STRUCTURE_LOST',{at:live.marketObservedAtMs});
    lostAt??=live.marketObservedAtMs;
  }
  if(watch.version===2)return inspectDefinitive(watch,symbol,bars,now,start,liveTime,live,liveOK,state,lostAt);
  let reclaim=null, confirmation=null, freshBox=null;
  for(let t=start;t<liveTime;t+=MIN){
    const b=bars.get(t);
    if(b.close<watch.level){reclaim=null;confirmation=null;freshBox=null;continue;}
    if(freshBox && b.low<freshBox.low)freshBox=null;
    const a=bars.get(t-2*MIN), test=bars.get(t-MIN);
    if(t>=start+2*MIN&&a?.low>watch.level&&test?.low>=a.low&&
      (test.high<=a.high||test.close<=a.close)&&b.close>Math.max(a.high,test.high)&&b.close>b.open){
      freshBox={confirmedMs:t+MIN,high:Math.max(a.high,test.high),low:a.low};
    }
    if(!reclaim && b.low<=watch.level && b.close>watch.level){reclaim=b;continue;}
    if(reclaim && b.low<reclaim.low){reclaim=null;confirmation=null;continue;}
    if(reclaim && !confirmation && b.close>reclaim.high && b.close>b.open)confirmation=b;
  }
  const retest=confirmation ? {confirmedMs:confirmation.marketCloseTimeMs+1,high:reclaim.high,low:reclaim.low,route:'RETESTE_RECUPERADO'} : null;
  const trigger = freshBox && (!retest || freshBox.confirmedMs>retest.confirmedMs) ? {...freshBox,route:'NOVA_BASE_DEFENDIDA'} : retest;
  if(!trigger || now-trigger.confirmedMs>FRESH_MS)return state(reclaim?'WAIT_FRESH_BREAK':'WAIT_RECLAIM');
  if(bars.get(liveTime-MIN)?.close<trigger.high || !liveOK || live.close<trigger.high || live.low<=watch.floor)return state('WAIT_LIVE_HOLD');
  return state('READY',{confirmedMs:trigger.confirmedMs,reclaimHigh:trigger.high,defendedLow:trigger.low,price:live.close,route:trigger.route});
}

// A stopped setup may recover at the old stop (not the old entry) or form
// a genuinely new defended base. Only closed post-stop evidence qualifies.
function inspectHardStop(watch,symbol,bars,now,liveTime,live,liveOK,state){
  const start=Math.floor(watch.closedMs/MIN)*MIN;
  const closed=[];
  for(let t=start;t<liveTime;t+=MIN){
    const b=bars.get(t);
    if(!tickRow(b,symbol,t,now,true))return state('WAIT_USDM_1M',{kind:'HARD_STOP'});
    closed.push(b);
  }
  let low=Infinity, swept=false, trigger=null, armed=null;
  for(let i=0;i<closed.length;i++){
    const b=closed[i], end=b.marketCloseTimeMs+1;
    if(b.low<low){low=b.low;trigger=null;armed=null;}
    if(b.low<=watch.floor)swept=true;
    if(trigger&&(b.low<trigger.low||b.close<trigger.level))trigger=null;
    if(end<=watch.closedMs)continue;
    const flow=b.volume>0&&Number.isFinite(b.observedBuyQuote)&&b.observedBuyQuote>b.volume/2&&b.observedBuyQuote<=b.volume;
    // A close back through the old stop arms a sweep, not a new wave.
    // Freeze the actual reclaim candle's high. A subsequent final close
    // must break that high with buyer flow and the swept low still intact.
    // A separately defended new base below the old entry remains eligible.
    if(armed&&b.close<watch.floor)armed=null;
    if(armed&&!trigger&&end>armed.armedAt&&b.close>armed.high&&b.close>b.open&&flow){
      trigger={low:armed.low,level:armed.high,confirmedMs:end,route:'STOP_SWEEP_RECLAIM',
        sweepArmedAt:armed.armedAt,reclaimedFloor:watch.floor};
    }
    if(swept&&!armed&&b.close>watch.floor&&b.close>b.open&&flow){
      armed={high:b.high,low,armedAt:end};
    }
    const prev=closed[i-2],test=closed[i-1];
    if(prev&&test&&test.marketCloseTimeMs+1>watch.closedMs&&test.low<prev.low&&
      test.low>low&&b.low>test.low&&b.close>test.high&&b.close>b.open&&flow){
      trigger={low:test.low,level:test.high,confirmedMs:end,route:'STOP_NEW_DEFENDED_BASE'};
    }
  }
  const context={kind:'HARD_STOP',watchVersion:2,symbol,newWave:false};
  if(!trigger||now-trigger.confirmedMs>FRESH_MS)return state('WAIT_FRESH_BREAK',{...context,...(armed?{sweepArmedAt:armed.armedAt,sweepHigh:armed.high,defendedLow:armed.low}:{})});
  if(!liveOK||live.close<trigger.level||live.low<=trigger.low||closed.at(-1)?.close<trigger.level)
    return state('WAIT_LIVE_HOLD',context);
  const recent=[];for(let t=trigger.confirmedMs-MIN;recent.length<16;t-=MIN){const b=bars.get(t);if(!tickRow(b,symbol,t,now,true))break;recent.unshift(b);}
  if(recent.length<5)return state('WAIT_USDM_1M',context);
  const typical=require('./paper-micro-timing').typicalRange(recent);
  const stop=trigger.low-typical*.2;
  if(!positive(stop)||stop>=trigger.low||stop>=live.close)return state('WAIT_STRUCTURAL_STOP',context);
  return state('READY',{...context,newWave:true,confirmedMs:trigger.confirmedMs,reclaimHigh:trigger.level,defendedLow:trigger.low,
    structuralStop:stop,price:live.close,route:trigger.route,...(trigger.sweepArmedAt?{sweepArmedAt:trigger.sweepArmedAt,reclaimedFloor:trigger.reclaimedFloor}:{})});
}

// A new wave requires a freshly defended micro floor. The 18-candle chart
// labels and 5-candle local sweep have different names and provenance.
// The first completed pullback candle may predate the canonical close,
// but its subsequent breakout must be observed AFTER the close.
function inspectDefinitive(watch,symbol,bars,now,start,liveTime,live,liveOK,state,lostAt){
  const closed=[];
  for(let t=liveTime-MIN;closed.length<80;t-=MIN){
    const b=bars.get(t);if(!tickRow(b,symbol,t,now,true))break;
    closed.unshift(b);
  }
  let armed=null,trigger=null,utad=null,lastChart=null,acceptedSpring=null;
  for(let i=0;i<closed.length;i++){
    const b=closed[i],end=b.marketCloseTimeMs+1;
    const chart=eventAt(closed,i,18),local=eventAt(closed,i,5);
    if(chart)lastChart={type:chart.type,at:end,high:chart.high,low:chart.low};
    if(chart?.type==='UTAD'){utad={high:chart.high,at:end};trigger=null;}
    if(utad&&b.close>utad.high)utad=null;
    if(b.marketOpenTimeMs<start-5*MIN)continue;
    if(lostAt&&end<lostAt){armed=null;trigger=null;acceptedSpring=null;continue;}
    if(armed&&b.low<armed.low){armed=null;trigger=null;}
    if(acceptedSpring&&b.low<acceptedSpring.low){acceptedSpring=null;trigger=null;}
    if(trigger&&b.low<trigger.low)trigger=null;
    if(trigger&&b.close<trigger.high)trigger=null;
    if(armed&&end>watch.closedMs&&b.close>armed.high&&b.close>b.open){
      trigger={...armed,confirmedMs:end};acceptedSpring=trigger;
      // A reclaimed spring after an upthrust is a new setup; the old
      // upper liquidity level is a target/context, not an entry requirement.
      if(utad&&armed.setupAt>utad.at)utad=null;
      armed=null;
    }
    if((lostAt?chart?.type==='SPRING':(chart?.type==='SPRING'||local?.type==='SPRING'))&&
        (lostAt||b.low>watch.floor)&& (lostAt||b.close>watch.level)){
      armed={low:b.low,high:b.high,route:lostAt?'WYCKOFF_NOVA_ONDA':chart?.type==='SPRING'?'WYCKOFF_SPRING_18':'SWEEP_LOCAL_5',setupAt:end,newWave:Boolean(lostAt)};
    }
    // Defended retest of a real pullback: lower low vs prior bar, then
    // a higher low with bullish recovery above its high (not every green tick).
    const a=closed[i-2],test=closed[i-1];
    if(a&&test&&test.low<a.low&&b.low>test.low&&b.close>test.high&&b.close>b.open&&
        (lostAt?acceptedSpring&&test.low>acceptedSpring.low&&b.close>=acceptedSpring.high:test.low>watch.floor&&b.close>watch.level)&&end>watch.closedMs){
      const candidate={low:test.low,high:test.high,route:lostAt?'WYCKOFF_NOVA_ONDA_RELOAD':'RELOAD_FUNDO_DEFENDIDO',newWave:Boolean(lostAt),setupAt:test.marketCloseTimeMs+1,confirmedMs:end};
      if(!trigger||candidate.confirmedMs>trigger.confirmedMs)trigger=candidate;
    }
  }
  const context={lastChart,utad,watchVersion:2,symbol,lostAt};
  if(lostAt&&!acceptedSpring)return state('STRUCTURE_LOST',context);
  if(utad)return state('WAIT_WYCKOFF_RECLAIM',context);
  if(!trigger||now-trigger.confirmedMs>FRESH_MS)return state('WAIT_FRESH_BREAK',context);
  if(!liveOK||live.close<trigger.high||live.low<=trigger.low||
    closed.at(-1)?.close<trigger.high)return state('WAIT_LIVE_HOLD',context);
  const recent=closed.slice(-14);
  if(recent.length<5)return state('WAIT_USDM_1M',context);
  const range=recent.reduce((sum,b,i)=>sum+Math.max(b.high-b.low,i?Math.abs(b.high-recent[i-1].close):0,i?Math.abs(b.low-recent[i-1].close):0),0)/recent.length;
  const stop=trigger.low-range*.2;
  if(!((trigger.newWave?stop>0:stop>watch.floor)&&stop<live.close))return state('WAIT_STRUCTURAL_STOP',context);
  return state('READY',{...context,confirmedMs:trigger.confirmedMs,reclaimHigh:trigger.high,
    defendedLow:trigger.low,structuralStop:stop,price:live.close,route:trigger.route,newWave:trigger.newWave===true});
}

function gateAfterBe(base,observation){
  if(!observation||observation.mode==='SHADOW_ONLY')return base;
  return observation.status==='READY'
    ? {allowed:true,mode:observation.kind==='HARD_STOP'?'PAPER_STOP_NEW_STRUCTURE_1M':'PAPER_BE_RECLAIM_1M',reason:'retomada_1m_confirmada',remainingSec:0}
    : {allowed:false,mode:observation.kind==='HARD_STOP'?'PAPER_STOP_WATCH_1M':'PAPER_BE_WATCH_1M',remainingSec:base.remainingSec,
        reason:({STRUCTURE_LOST:'retomada_1m_perdeu_fundo_original',WAIT_USDM_1M:'retomada_1m_aguarda_dados_usdm',
          WAIT_RECLAIM:'retomada_1m_aguarda_recuperar_nivel',WAIT_FRESH_BREAK:'retomada_1m_aguarda_rompimento_novo',
          WAIT_LIVE_HOLD:'retomada_1m_aguarda_sustentar_nivel',WAIT_WYCKOFF_RECLAIM:'retomada_1m_utad_sem_recuperacao',WAIT_STRUCTURAL_STOP:'retomada_1m_stop_estrutural_invalido'})[observation.status]||'retomada_1m_aguardando'};
}
// Describe the exact same chart markers on each native closed frame. This
// is evidence for every original entry, not a second global scoring engine.
function readWyckoffContext(stream,symbol,now){
  const frames={};
  for(const [tf,step] of [['1m',MIN],['5m',5*MIN],['15m',15*MIN]]){
    const rows=stream?.closedWindow(symbol,tf,44,now)||[];
    const final=rows.length>=19&&rows.every((b,i)=>b.marketSource==='BINANCE_USDM'&&b.marketSymbol===symbol&&b.marketTf===tf&&
      b.marketOpenTimeMs===Math.floor(now/step)*step-(rows.length-i)*step&&b.marketCloseTimeMs===b.marketOpenTimeMs+step-1&&
      b.marketObservedAtMs>b.marketCloseTimeMs&&b.marketObservedAtMs<=now);
    if(!final){frames[tf]={status:'UNAVAILABLE'};continue;}
    let last=null;
    for(let i=Math.max(18,rows.length-12);i<rows.length;i++){
      const marker=eventAt(rows,i);if(marker)last={...marker,at:rows[i].marketCloseTimeMs+1};
    }
    frames[tf]={status:'CLOSED_USDM',last};
  }
  return {mode:'CONTEXT_ONLY_EXCEPT_REENTRY',observedAt:now,frames};
}
module.exports={surfExitEvidence,inspectSurfReentry,openWatch,inspectWatch,activeReentrySymbols,recoverClosedWatches,gateAfterBe,readWyckoffContext};

'use strict';
const MIN=60000, WATCH_MS=30*MIN, FRESH_MS=3*MIN;
const WS='BINANCE_USDM_PUBLIC_WS';
const FINAL_TRANSPORTS=new Set([WS,'BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS']);
const positive=x=>Number.isFinite(x)&&x>0;
const validSymbol=x=>typeof x==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(x);

function openWatch(position, record, exit, reason) {
  // Called only after canonical Paper close. Do not infer from aggregate ROE,
  // which can be positive after a partial even when the residual exits at 0x0.
  if(reason!=='STOP 0x0 / ESCADA'||position?.source!=='PAPER_CLOUD'||
    position.side!=='LONG'||position.beLocked!==true||!position.legacyPaperReceipt||
    position.surfPresetVersion!==2||!validSymbol(position.symbol)||
    !Number.isSafeInteger(record?.closedAt)||!record.id||position.paperReentryFrom||
    ![position.entry,position.initialStop,position.stop,exit].every(positive)||
    position.initialStop>=position.entry||position.initialStop>=exit||
    position.stop<position.entry)return null;
  return {version:1,id:String(record.id),symbol:position.symbol,side:'LONG',
    closedMs:record.closedAt,floor:position.initialStop,level:Math.max(position.entry,position.stop,exit)};
}
function tickRow(b,sym,t,now,closed){
  return b?.marketSource==='BINANCE_USDM'&&(closed?FINAL_TRANSPORTS.has(b.marketTransport):b.marketTransport===WS)&&b.marketSymbol===sym&&b.marketTf==='1m'&&
    b.marketOpenTimeMs===t&&b.marketCloseTimeMs===t+MIN-1&&Number.isSafeInteger(b.marketObservedAtMs)&&
    b.marketObservedAtMs<=now&&(closed?b.marketObservedAtMs>b.marketCloseTimeMs:now-b.marketObservedAtMs<=14000&&b.marketObservedAtMs>=t)&&
    [b.open,b.high,b.low,b.close].every(positive)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
}
function activeWatch(watch,symbol,now){
  return watch?.version===1&&watch.side==='LONG'&&watch.symbol===symbol&&validSymbol(symbol)&&Boolean(watch.id)&&
    Number.isSafeInteger(now)&&Number.isSafeInteger(watch.closedMs)&&positive(watch.floor)&&positive(watch.level)&&
    watch.floor<watch.level&&now>=watch.closedMs&&now-watch.closedMs<WATCH_MS;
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
      now-row.closedAt>=WATCH_MS)continue;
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
  for(let t=start;t<liveTime;t+=MIN){
    const b=bars.get(t);
    if(!tickRow(b,symbol,t,now,true))return state('WAIT_USDM_1M');
    if(b.low<=watch.floor)return state('STRUCTURE_LOST',{at:t+MIN});
  }
  if(liveOK && live.low<=watch.floor && liveTime>=start)return state('STRUCTURE_LOST',{at:live.marketObservedAtMs});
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
function gateAfterBe(base,observation){
  if(!observation)return base;
  return observation.status==='READY'
    ? {allowed:true,mode:'PAPER_BE_RECLAIM_1M',reason:'retomada_1m_confirmada',remainingSec:0}
    : {allowed:false,mode:'PAPER_BE_WATCH_1M',remainingSec:base.remainingSec,
        reason:({STRUCTURE_LOST:'retomada_1m_perdeu_fundo_original',WAIT_USDM_1M:'retomada_1m_aguarda_dados_usdm',
          WAIT_RECLAIM:'retomada_1m_aguarda_recuperar_nivel',WAIT_FRESH_BREAK:'retomada_1m_aguarda_rompimento_novo',
          WAIT_LIVE_HOLD:'retomada_1m_aguarda_sustentar_nivel'})[observation.status]||'retomada_1m_aguardando'};
}
module.exports={openWatch,inspectWatch,activeReentrySymbols,recoverClosedWatches,gateAfterBe};

'use strict';
const FRAME={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const WS='BINANCE_USDM_PUBLIC_WS', REST='BINANCE_USDM_PUBLIC_REST';
const AGG_5='BINANCE_USDM_FINAL_1M_AGGREGATE', REC='BINANCE_USDM_RECORDER_WS', AGG_15='BINANCE_USDM_FINAL_5M_AGGREGATE';
const valid5=new Set([WS,REST,REC,AGG_5]);
const valid15=new Set([WS,REST,REC,AGG_15]);
const AGG_1H='BINANCE_USDM_FINAL_15M_AGGREGATE';
const validMacro=new Set([WS,REST,REC,'BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE']);
const valid1h=new Set([...validMacro,AGG_1H]);
const pos=x=>Number.isFinite(x)&&x>0;
function exactRow(row,symbol,tf,now){
  const len=FRAME[tf],o=row?.marketOpenTimeMs,c=row?.marketCloseTimeMs,ts=row?.marketObservedAtMs;
  return Object.hasOwn(FRAME,tf)&&row?.marketSource==='BINANCE_USDM'&&row.marketSymbol===symbol&&row.marketTf===tf&&
    [o,c,ts].every(Number.isSafeInteger)&&o>0&&o%len===0&&c===o+len-1&&o<=ts&&ts<=now&&row.time===o/1000&&
    [row.open,row.high,row.low,row.close].every(pos)&&row.low<=Math.min(row.open,row.close)&&row.high>=Math.max(row.open,row.close);
}
function exactExitTape(rows,symbol,now){
  const minute=Math.floor(now/FRAME['1m'])*FRAME['1m'];
  const clean=(Array.isArray(rows)?rows:[]).filter(b=>exactRow(b,symbol,'1m',now)&&
    (b.marketTransport===WS || b.marketTransport===REST || b.marketTransport===REC || b.marketTransport===undefined));
  const byOpen=new Map(clean.map(x=>[x.marketOpenTimeMs,x]));
  const closed=[];
  // Only bounded, contiguous completed candles. If the last close is missing,
  // protect with the verified live price but do not invent an OHLC path.
  for(let t=minute-FRAME['1m'];closed.length<64;t-=FRAME['1m']){
    const b=byOpen.get(t);
    if(!b||b.marketObservedAtMs<=b.marketCloseTimeMs)break;
    closed.push(b);
  }
  const current=byOpen.get(minute);
  const live=current&&current.marketTransport!==REST&&current.marketTransport!==REC&&current.marketObservedAtMs<=current.marketCloseTimeMs&&
    now-current.marketObservedAtMs<=14000 ? current:null;
  return {closed:closed.reverse(),live};
}
// Exit candles and the live mark are independent evidence. A native final
// 1m close remains usable during the interval before the next live mark.
function readStructuralExitTape(stream,symbol,now,history=[]){
  const closed=stream?.closedWindow(symbol,'1m',64,now)||[];
  const mark=stream?.window(symbol,'1m',1,now)||[];
  return exactExitTape([...(Array.isArray(history)?history:[]),...closed,...mark],symbol,now);
}
// Prefer a native 15m close. Fill holes with exactly three received,
// aligned 5m closes of the same contract, never with an in-progress candle.
function closedSurfStructure(native15,five,symbol,now){
  const final=(b,tf,allowed)=>exactRow(b,symbol,tf,now)&&allowed.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs;
  const map=new Map((native15||[]).filter(x=>final(x,'15m',valid15)).map(b=>[b.marketOpenTimeMs,b]));
  const inputs=new Map((five||[]).filter(x=>final(x,'5m',valid5)).map(b=>[b.marketOpenTimeMs,b]));
  const frame=FRAME['15m'], step=FRAME['5m'];
  const end=Math.floor(now/frame)*frame;
  for(let t=end-frame;t>=end-48*frame;t-=frame){
    if(map.has(t))continue;
    const parts=[inputs.get(t),inputs.get(t+step),inputs.get(t+2*step)];
    if(parts.some(x=>!x))continue;
    map.set(t,{time:t/1000,marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'15m',marketTransport:AGG_15,
      marketOpenTimeMs:t,marketCloseTimeMs:t+frame-1,marketObservedAtMs:Math.max(...parts.map(b=>b.marketObservedAtMs)),
      open:parts[0].open,high:Math.max(...parts.map(b=>b.high)),low:Math.min(...parts.map(b=>b.low)),close:parts[2].close});
  }
  return [...map.values()].sort((a,b)=>a.marketOpenTimeMs-b.marketOpenTimeMs);
}
function readSurfStructure(stream,symbol,now){
  return closedSurfStructure(
    stream?.availableClosedBars(symbol,'15m',48,now),
    stream?.availableClosedBars(symbol,'5m',144,now),symbol,now);
}
// Recover a complete 1h bar from exactly four verified, aligned 15m
// closes, without requesting another market feed or forward-filling gaps.
function closedMacroSurfStructure(native1h,quarter,symbol,now){
  const final=(b,tf,allowed)=>exactRow(b,symbol,tf,now)&&allowed.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs;
  const map=new Map((native1h||[]).filter(b=>final(b,'1h',valid1h)).map(b=>[b.marketOpenTimeMs,b]));
  const inputs=new Map((quarter||[]).filter(b=>final(b,'15m',valid15)).map(b=>[b.marketOpenTimeMs,b]));
  const frame=FRAME['1h'], step=FRAME['15m'], end=Math.floor(now/frame)*frame;
  for(let t=end-frame;t>=end-24*frame;t-=frame){
    if(map.has(t))continue;
    const parts=[0,1,2,3].map(i=>inputs.get(t+i*step));
    if(parts.some(x=>!x))continue;
    map.set(t,{time:t/1000,marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'1h',marketTransport:AGG_1H,
      marketOpenTimeMs:t,marketCloseTimeMs:t+frame-1,marketObservedAtMs:Math.max(...parts.map(b=>b.marketObservedAtMs)),
      open:parts[0].open,high:Math.max(...parts.map(b=>b.high)),low:Math.min(...parts.map(b=>b.low)),close:parts[3].close});
  }
  return [...map.values()].filter(b=>b.marketCloseTimeMs<now).sort((a,b)=>a.marketOpenTimeMs-b.marketOpenTimeMs);
}
function readMacroSurfStructure(stream,symbol,now,quarter=[]){
  return closedMacroSurfStructure(stream?.closedWindow(symbol,'1h',48,now),quarter,symbol,now);
}
function partialsVerified(w,now){
  const a=w?.partials;
  const count=w?.paperStructuralSurfVersion===2?w.partialStage:2;
  if(![1,2].includes(count)||w?.partialStage!==count||w.beLocked!==true||!pos(w.qtyInitial)||!pos(w.qtyOpen)||
    !pos(w.liq1)||!pos(w.liq2)||w.liq2<=w.liq1||(w.paperStructuralSurfVersion!==2&&w.stop<w.liq1)||
    !Array.isArray(a)||a.length!==count||a[0]?.type!=='LIQ1'||(count===2&&a[1]?.type!=='LIQ2')||
    a.some(f=>!pos(f.qty)||!Number.isSafeInteger(f.at)||f.at>now||f.at<(w.openedSec||0)*1000)||
    (count===2&&a[0].at>a[1].at)||Math.abs(a.reduce((sum,x)=>sum+x.qty,0)+w.qtyOpen-w.qtyInitial)>Math.max(1e-10,w.qtyInitial*1e-8))return null;
  return w.paperStructuralSurfVersion===2?a[0].at:a[1].at;
}
function observedWall(book,symbol,side,now,pivot,price,ignore=0){
  if(book?.ok!==true||book.symbol!==symbol||!Number.isSafeInteger(book.ts)||now-book.ts<0||now-book.ts>75000||
    !pos(book.refPrice)||Math.abs(book.refPrice/price-1)>0.02)return null;
  const walls=side==='BID'?book.topBidWalls:book.topAskWalls;
  return (Array.isArray(walls)?walls:[]).filter(w=>w?.side===side&&pos(w.price)&&pos(w.usd)&&
    w.isFirm===true&&w.isSpoofSuspect===false&&Array.isArray(w.exchanges)&&w.exchanges.length===1&&
    w.exchanges[0]==='BINANCE_PERP'&&(!ignore||Math.abs(w.price/ignore-1)>0.0015)&&(side==='BID'?w.price<=pivot&&w.price>=pivot*0.994:w.price>price))
    .sort((a,b)=>side==='BID'?b.price-a.price:a.price-b.price)[0]||null;
}
// A pivot only becomes usable after two subsequent bars close. The candidate
// can be applied to future prices only, never to the wick which confirmed it.
function proposeTrailForFrame(w,rows,book,px,now,tf){
  if(tf==='1h'&&w.paperSurfTrailVersion!==3)return null;
  const liq2At=partialsVerified(w,now);
  if(!liq2At||!pos(px))return null;
  const frame=FRAME[tf], expected=Math.floor(now/frame)*frame-frame, allowed=tf==='1h'?valid1h:valid15;
  const map=new Map((Array.isArray(rows)?rows:[]).filter(b=>exactRow(b,w.symbol,tf,now)&&
    allowed.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs)
    .map(b=>[b.marketOpenTimeMs,b]));
  const t=[];
  for(let at=expected;t.length<24&&map.has(at);at-=frame)t.push(map.get(at));
  t.reverse();
  const adaptive=w.paperStructuralSurfVersion===2&&[2,3].includes(w.paperSurfTrailVersion);
  const previousConfirmed=Number(w.structuralSurf?.confirmedAt||0);
  const previousPivot=Number(w.structuralSurf?.pivot||0);
  const propose=(b,confirmed,kind)=>{
    if(b.marketOpenTimeMs<liq2At || confirmed<=previousConfirmed || (adaptive&&b.low<=previousPivot))return null;
    const wall=observedWall(book,w.symbol,'BID',now,b.low,px);
    const lower=estimateMagnet(book,w.symbol,px,now,'LONG',b.low);
    const anchor=Math.min(b.low,wall?.price||b.low,lower?.price||b.low);
    const stop=Number((anchor*0.9995).toPrecision(10));
    if(!(stop>w.stop&&stop<px))return null;
    const resistance=observedWall(book,w.symbol,'ASK',now,b.low,px);
    return {stop,pivot:b.low,pivotAt:b.marketOpenTimeMs,confirmedAt:confirmed,appliedAt:now,
      support:wall?.price||null,lowerPool:lower?.price||null,resistance:resistance?.price||null,
      mode:lower?'FUNDO_E_BOLSAO_INFERIOR_ESTIMADO':wall?'FUNDO_E_LIQUIDEZ_USDM':kind==='RECLAIM'?'FUNDO_DEFENDIDO_'+tf.toUpperCase():'FUNDO_'+tf.toUpperCase(),
      ...(adaptive?{confirmation:kind}: {}),...(w.paperSurfTrailVersion===3?{tf,source:'BINANCE_USDM_CLOSED_STRUCTURE'}:{})};
  };
  let best=null;
  for(let i=t.length-3;i>=2;i--){
    const b=t[i], confirmed=t[i+2].marketCloseTimeMs+1;
    if(b.marketOpenTimeMs<liq2At || confirmed<=previousConfirmed)continue;
    if(![-2,-1,1,2].every(k=>b.low<t[i+k].low))continue;
    if(t.slice(i+1).some(c=>c.low<=b.low))continue;
    best=propose(b,confirmed,'PIVOT_2X2');
    if(!adaptive)return best;
    if(best)break;
  }
  if(!adaptive)return best;
  // A rising market may never form a 2x2 pivot: both left lows are lower.
  // Require an actual retracement, then a completed 15m reclaim above both
  // preceding highs, with the pullback low untouched. Only future prices
  // see the ratchet. No ROE, fixed profit threshold or EMA micro stop.
  for(let i=t.length-2;i>=1;i--){
    const prev=t[i-1], b=t[i];
    if(b.marketOpenTimeMs<liq2At || b.low>=prev.close ||
      !(b.low<prev.low || b.close<prev.close) ||
      t.slice(i+1).some(c=>c.low<=b.low))continue;
    const ceiling=Math.max(prev.high,b.high);
    const recovered=t.slice(i+1,i+4).find(c=>c.close>ceiling);
    if(!recovered)continue;
    const candidate=propose(b,recovered.marketCloseTimeMs+1,'RECLAIM');
    if(candidate&&(!best||candidate.stop>best.stop))best=candidate;
  }
  return best;
}
// Experimental refinement, only for newly versioned PAPER positions.
// A rising 15m stair confirms a shelf without requiring a 2x2 pivot.
// The broad trail stays authoritative while 1h is expanding or missing,
// even before Liq2: an early ratchet would otherwise cut the later runner.
function proposeAdaptiveStair(w,rows,book,px,now,hour=[]){
  if(w.paperSurfAdaptiveVersion!==1||w.paperSurfTrailVersion!==3||w.paperStructuralSurfVersion!==2||!pos(px))return null;
  const fillAt=partialsVerified(w,now);
  if(!fillAt)return null;
  const contiguous=(input,tf,allowed,n)=>{
    const frame=FRAME[tf],end=Math.floor(now/frame)*frame;
    const map=new Map((Array.isArray(input)?input:[]).filter(b=>exactRow(b,w.symbol,tf,now)&&allowed.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs)
      .map(b=>[b.marketOpenTimeMs,b]));
    const result=[];for(let t=end-frame;result.length<n&&map.has(t);t-=frame)result.push(map.get(t));
    return result.reverse();
  };
  const h=contiguous(hour,'1h',valid1h,3);
  const expanding=h.length===3&&['high','low','close'].every(k=>h[0][k]<h[1][k]&&h[1][k]<h[2][k]);
  if(h.length!==3||expanding)return null;
  const q=contiguous(rows,'15m',valid15,12);
  let best=null;
  // At most nine completed 15m confirmations. A shelf that was touched
  // or undercut afterwards is not defended. Apply only to future quotes.
  for(let i=Math.max(2,q.length-9);i<q.length;i++){
    if(i<3)continue;
    const [a,b,c]=q.slice(i-2,i+1),confirmedAt=c.marketCloseTimeMs+1;
    if(b.marketOpenTimeMs<fillAt||confirmedAt<=Number(w.structuralSurf?.confirmedAt||0)||
       !(b.low>a.low&&c.low>b.low&&c.close>b.high&&b.high>a.high)||
       q.slice(i+1).some(x=>x.low<=b.low))continue;
    const wall=observedWall(book,w.symbol,'BID',now,b.low,px),lower=estimateMagnet(book,w.symbol,px,now,'LONG',b.low);
    const anchor=Math.min(b.low,wall?.price||b.low,lower?.price||b.low);
    const stop=Number((anchor*0.9995).toPrecision(10));
    if(!(stop>w.stop&&stop<px)||best&&stop<=best.stop)continue;
    const resistance=observedWall(book,w.symbol,'ASK',now,b.low,px);
    best={stop,pivot:b.low,pivotAt:b.marketOpenTimeMs,confirmedAt,appliedAt:now,
      support:wall?.price||null,lowerPool:lower?.price||null,resistance:resistance?.price||null,
      mode:'ESCADA_15M_ADAPTATIVA',confirmation:'ESCADA_CONFIRMADA',tf:'15m',source:'BINANCE_USDM_CLOSED_STRUCTURE',
      macroState:h.length!==3?'UNAVAILABLE':expanding?'EXPANDING':'NOT_EXPANDING'};
  }
  return best;
}
// New positions may defend a higher, confirmed 1h floor even if the
// 15m tape has a hole. Choose only an actual tighter valid structural stop.
// The v2 position plan and its historical behavior are untouched.
// A paid runner may use the confirmed higher clock rather than the
// tightest local shelf. Never lower an existing stop, invent a partial,
// defer a liquidity rejection or treat a missing macro frame as bullish.
// A prior 4h false break can be superseded before the next 4h candle
// closes by two actually final hourly closes above that SAME frozen range.
// A paid position should not promote a local stop solely on the stale
// higher-frame label. This is a new-position PAPER refinement, never a
// permission to lower a stop or override an actual liquidity exit.
function recoveredHourlyRange(w,baseline,wave,px,now,hour){
 if(w.paperMacroRecoveryRunnerVersion!==1||w.paperMacroRecoveryRunnerPaper!==true||
   baseline?.tf!=='15m'||wave?.symbol!==w.symbol||wave.now!==now||
   ['UNAVAILABLE','INVALIDATION'].includes(wave.state))return null;
 const h=wave.frames?.['1h'],four=wave.frames?.['4h'];
 const fresh=(f,k)=>f&&f.count>=8&&f.at===Math.floor(now/FRAME[k])*FRAME[k]&&pos(f.close);
 if(!fresh(h,'1h')||!fresh(four,'4h')||four.event!=='FALSE_BREAK'||
   !['DEFENDED_RETEST','ACCEPTED'].includes(h.event)||h.expanding!==true||
   !pos(four.high)||px<=four.high)return null;
 const end=Math.floor(now/FRAME['1h'])*FRAME['1h'];
 const map=new Map((Array.isArray(hour)?hour:[]).filter(b=>exactRow(b,w.symbol,'1h',now)&&valid1h.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs).map(b=>[b.marketOpenTimeMs,b]));
 const [a,b,c]=[3,2,1].map(i=>map.get(end-i*FRAME['1h']));
 if(!a||!b||!c||b.marketOpenTimeMs<four.at||c.close!==h.close||
   !(b.close>Math.max(a.high,four.high)&&c.close>Math.max(b.high,four.high)&&b.low>w.initialStop&&c.low>b.low))return null;
 return {tf:'1h',recoveredCeiling:four.high,failed4hAt:four.at,firstAcceptance:b.marketCloseTimeMs+1,lastAcceptance:c.marketCloseTimeMs+1,defendedLow:b.low};
}
// Snapshot diagnostics only. Preserve the original selection and every
// binding stop, including the net floor when a macro runner is on hold.
function runnerDiagnostics(w,px,now,hasGap=false){
  const flags=[],net=w.paperNetProtection;
  if(hasGap)flags.push('HISTORY_GAP');
  if(!w.partialStage)flags.push('NO_PAID_STAGE');
  else {
    if(!partialsVerified(w,now))flags.push('PARTIALS_UNVERIFIED');
    if(!Array.isArray(w.partials)||w.partials.some(p=>!Number.isFinite(p?.netUsd))||
       !pos(w.realizedUsd)||Math.abs(w.partials.reduce((s,p)=>s+p.netUsd,0)-w.realizedUsd)>1e-7)
      flags.push('NET_MISMATCH');
    if(net?.source!=='LIQ1_LEDGER_NET'||!pos(net.price)||!pos(net.realizedUsd))flags.push('NO_NET_RECEIPT');
    else {
      if(!pos(net.remainingQty)||Math.abs(net.remainingQty-w.qtyOpen)>Math.max(1e-10,w.qtyInitial*1e-8))flags.push('RECEIPT_QTY');
      if(Math.abs(net.realizedUsd-w.realizedUsd)>1e-7)flags.push('RECEIPT_NET');
    }
  }
  if(!pos(w.initialStop)||!pos(w.stop)||w.stop<Math.max(w.initialStop,net?.price||0))flags.push('INVALID_STOP');
  if(!pos(px)||px<=w.stop)flags.push('STOP_OR_PRICE');
  return flags;
}
function selectMacroRunner(w,baseline,macro,wave,px,now,hasGap=false,hour=[]){
  const result=(mode,reason,trail)=>({trail,runner:{version:1,mode,reason,tf:wave?.tf??null,
    ...(reason==='NET_OR_DATA_NOT_VERIFIED'?{unverified:runnerDiagnostics(w,px,now,hasGap)}:{}),
    localStop:baseline?.stop??null,macroStop:macro?.stop??null}});
  if(w.paperMacroRunnerVersion!==1)return {trail:baseline,runner:null};
  if(w.paperMacroRunnerPaper!==true)return result('BASELINE','DISABLED',baseline);
  const net=w.paperNetProtection;
  if(hasGap||!partialsVerified(w,now)||net?.source!=='LIQ1_LEDGER_NET'||
    !pos(net.price)||!pos(net.realizedUsd)||!pos(w.realizedUsd)||!pos(w.initialStop)||
    !pos(w.stop)||!pos(px)||w.stop<Math.max(w.initialStop,net.price)||px<=w.stop)
    return result('BASELINE','NET_OR_DATA_NOT_VERIFIED',baseline);
  const frames=wave?.frames,tf=wave?.tf,m=frames?.[tf],h=frames?.['1h'],four=frames?.['4h'];
  const fresh=(f,k)=>f&&f.count>=8&&f.at===Math.floor(now/FRAME[k])*FRAME[k]&&pos(f.close);
  const adverse=f=>['INVALIDATION','FALSE_BREAK'].includes(f?.event);
  const recovery=recoveredHourlyRange(w,baseline,wave,px,now,hour);
  if(recovery){
    const selected=macro&&macro.tf==='1h'&&macro.stop>w.stop&&macro.stop<px?macro:null;
    return {trail:selected,runner:{version:1,mode:selected?'MACRO_TRAIL':'HOLD_MACRO_RUNNER',
      reason:'PAID_1H_RECOVERED_4H_RANGE',tf:'1h',localStop:baseline.stop,macroStop:macro?.stop??null,recovery}};
  }
  // A mature, fully paid 4h runner can have an exhausted 1m/15m
  // impulse without its higher-timeframe trend being invalidated. Require
  // two post-partial, closed hourly advances, not a generic macro label.
  // Existing position plans are pinned; hard stop and paid net floor stay.
  if(w.paperMacroLocalExhaustionVersion===1&&w.paperMacroLocalExhaustionPaper===true&&
     w.partialStage===2&&baseline?.tf==='15m'&&wave?.symbol===w.symbol&&wave.now===now&&
     wave.tf==='4h'&&wave.state==='EXHAUSTION'&&fresh(h,'1h')&&fresh(four,'4h')&&
     !adverse(h)&&!adverse(four)&&h.expanding===true&&four.expanding===true){
    const end=Math.floor(now/FRAME['1h'])*FRAME['1h'];
    const map=new Map((Array.isArray(hour)?hour:[]).filter(b=>exactRow(b,w.symbol,'1h',now)&&valid1h.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs).map(b=>[b.marketOpenTimeMs,b]));
    const [a,b,c]=[3,2,1].map(i=>map.get(end-i*FRAME['1h']));
    if(a&&b&&c&&b.marketOpenTimeMs>=w.partials[0].at&&c.close===h.close&&
       ['high','low','close'].every(k=>a[k]<b[k]&&b[k]<c[k])&&b.low>w.initialStop&&px>c.low){
      const selected=macro&&macro.tf==='1h'&&macro.stop>w.stop&&macro.stop<px?macro:null;
      return result(selected?'MACRO_TRAIL':'HOLD_MACRO_RUNNER','PAID_4H_LOCAL_EXHAUSTION_HOURLY_HELD',selected);
    }
  }
  if(wave?.symbol!==w.symbol||wave.now!==now||!['1h','4h'].includes(tf)||
    !['SUSTAINED','PULLBACK','RESUMPTION'].includes(wave.state)||!fresh(h,'1h')||
    !fresh(four,'4h')||adverse(h)||adverse(four)||!m?.expanding)
    return result('BASELINE','MACRO_NOT_CONFIRMED',baseline);
  // A fresh, verified structure proposal can only raise the current stop.
  // No synthetic support price from the wave classification is used.
  const selected=macro&&macro.tf==='1h'&&macro.stop>w.stop&&macro.stop<px?macro:null;
  return result(selected?'MACRO_TRAIL':'HOLD_MACRO_RUNNER','PAID_MACRO_EXPANSION',selected);
}
function proposeTrailDecision(w,rows,book,px,now,hour=[],runnerContext={}){

  const local=proposeTrailForFrame(w,rows,book,px,now,'15m');
  if(w.paperSurfTrailVersion!==3)return {trail:local,runner:null};
  const macro=proposeTrailForFrame(w,hour,book,px,now,'1h');
  const baseline=macro&&(!local||macro.stop>local.stop)?macro:local;
  const stair=proposeAdaptiveStair(w,rows,book,px,now,hour);
  const best=stair&&(!baseline||stair.stop>baseline.stop)?stair:baseline;
  const selected=selectMacroRunner(w,best,macro,runnerContext.wave,px,now,runnerContext.hasGap,hour);
  // A historical one-minute gap is not an invalidation of a fresh native
  // higher-timeframe trend. Keep the already binding stop: do not ratchet a
  // paid runner onto a new local shelf solely because of missing old data.
  const wave=runnerContext.wave,net=w.paperNetProtection;
  const h=wave?.frames?.['1h'],f=wave?.frames?.['4h'];
  const fresh=(v,tf)=>v&&v.count>=8&&v.at===Math.floor(now/FRAME[tf])*FRAME[tf]&&pos(v.close);
  const paid=w.paperMacroRunnerVersion===1&&w.paperMacroRunnerPaper===true&&w.partialStage===2&&
    partialsVerified(w,now)&&net?.source==='LIQ1_LEDGER_NET'&&pos(net.price)&&pos(net.realizedUsd)&&pos(w.realizedUsd)&&
    pos(w.initialStop)&&w.stop>=Math.max(w.initialStop,net.price)&&px>w.stop;
  if(!paid)return selected;
  if(runnerContext.hasGap&&wave?.symbol===w.symbol&&wave.now===now&&wave.tf==='4h'&&
     ['SUSTAINED','PULLBACK','RESUMPTION'].includes(wave.state)&&fresh(h,'1h')&&fresh(f,'4h')&&
     f.expanding===true&&!['INVALIDATION','FALSE_BREAK'].includes(f.event)&&h.event!=='INVALIDATION'){
    return {trail:macro&&macro.stop>w.stop&&macro.stop<px?macro:null,
      runner:{...selected.runner,mode:'HOLD_MACRO_RUNNER',reason:'PAID_FRESH_MACRO_OLD_TAPE_GAP',tf:'4h'}};
  }
  // The progressive clock remains observational until replay can demonstrate
  // that preserving the hourly leg does not sacrifice other winning trades.
  if(!runnerContext.hasGap){
    const maturity=require('./paper-mature-clock').matureClock(w,rows,hour,wave,now,px);
    if(maturity&&selected.runner){
      const candidate=macro&&macro.stop>w.stop&&macro.stop<px?macro:null;
      const runner={...selected.runner,matureClock:maturity,maturityMode:'SHADOW_ONLY',
        maturityStop:candidate?.stop??w.stop};
      // The exact existing mature clock can preserve an already funded
      // root through local pullbacks. Never loosen an installed stop or
      // promote an invalidated hour/four-hour. Only a fresh trailing
      // proposal may raise the binding stop.
      if(w.paperMaturityAuthorityVersion===1&&best?.tf==='15m'&&fresh(h,'1h')&&fresh(f,'4h')&&
         !['INVALIDATION','FALSE_BREAK'].includes(h.event)&&!['INVALIDATION','FALSE_BREAK'].includes(f.event)&&
         maturity.hour.floor>w.initialStop&&px>maturity.hour.floor&&
         maturity.hour.confirmedAt>=w.partials[0].at&&best.stop>maturity.hour.floor){
        return {trail:candidate,runner:{...runner,maturityMode:'PAPER_SELECTIVE',mode:candidate?'MACRO_TRAIL':'HOLD_MACRO_RUNNER',reason:'PAID_CONFIRMED_HOUR_FLOOR'},shadowTrail:candidate};
      }
      return {trail:selected.trail,runner,shadowTrail:candidate};
    }
  }
  return selected;
}
function proposeTrail(w,rows,book,px,now,hour=[]){
  return proposeTrailDecision(w,rows,book,px,now,hour).trail;
}

function estimateMagnet(book,symbol,price,now,side,pivot=null) {
  const pool=book?.leveragePools;
  if(book?.symbol!==symbol||pool?.isEstimated!==true||
    pool.model!=='OHLCV_OI_LSR_FUNDING_LIQUIDATION_POOLS_V1'||
    !Number.isSafeInteger(pool.generatedAt)||now-pool.generatedAt<0||now-pool.generatedAt>300000||
    !pos(pool.referencePrice)||Math.abs(pool.referencePrice/price-1)>0.02)return null;
  const up=side==='SHORT', rows=up?pool.shortPoolsAbove:pool.longPoolsBelow;
  const next=(Array.isArray(rows)?rows:[]).filter(x=>
    x?.side===(up?'SHORT_LIQ':'LONG_LIQ')&&x.isVirgin===true&&pos(x.price)&&pos(x.usd)&&
    (up?x.price>price*1.001&&x.price<=price*1.15:x.price<price*0.999&&x.price>=price*0.85)&&
    (!pivot || (x.price<=pivot&&x.price>=pivot*0.994)))
    .sort((a,b)=>(up?a.price-b.price:b.price-a.price)||b.usd-a.usd)[0];
  return next ? {price:next.price,source:up?'SHORTS_ESTIMADOS':'LONGS_ESTIMADOS',seenAt:pool.generatedAt,estimatedUsd:next.usd} : null;
}

// Project the rolling squeeze objective independently from visible asks.
// Only a previously tracked fresh book wall can start the book-rejection rule.
// Estimated shorts/peaks and prices that merely cross a level are not fills.
function advanceLiquiditySurf(w,rows,book,live,now,macro=null){
  const fillAt=partialsVerified(w,now);
  const price=live?.close, observedAt=live?.marketObservedAtMs;
  if(!fillAt||!pos(price)||!Number.isSafeInteger(observedAt)||observedAt>now||now-observedAt>14000)return null;
  const prev=w.paperLiquiditySurf||{}, old=prev.bookTarget || (prev.target?.source==='BOOK_USDM'?prev.target:null);
  let visited=prev.visited&&now-prev.visited.at<=90*60000?prev.visited:null;
  if(old?.source==='BOOK_USDM'&&observedAt>=old.seenAt&&observedAt-old.seenAt<=(old.feed==='USD_M_DEPTH20_WS'?5000:75000)&&price>=old.price){
    visited={price:old.price,at:observedAt,source:old.source};
  }
  const frame=FRAME['15m'], expected=Math.floor(now/frame)*frame-frame;
  const map=new Map((Array.isArray(rows)?rows:[]).filter(b=>exactRow(b,w.symbol,'15m',now)&&
    valid15.has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs)
    .map(b=>[b.marketOpenTimeMs,b]));
  const depth=observedWall(book,w.symbol,'ASK',now,0,price,visited?.price);
  const bookTarget=depth?{price:depth.price,source:'BOOK_USDM',seenAt:book.ts,feed:book.bookFeed||'USD_M_COLLECTOR'}:null;
  const poolTarget=estimateMagnet(book,w.symbol,price,now,'SHORT');
  const lowerPool=estimateMagnet(book,w.symbol,price,now,'LONG');
  const bid=observedWall(book,w.symbol,'BID',now,price,price);
  const lowerBook=bid?{price:bid.price,source:'BOOK_USDM',seenAt:book.ts,feed:book.bookFeed||'USD_M_COLLECTOR'}:null;
  let target=poolTarget||bookTarget;
  if(!target){
    const bars=[];
    for(let t=expected;bars.length<48&&map.has(t);t-=frame)bars.push(map.get(t));
    bars.reverse();
    const peaks=bars.filter((b,i)=>i>=2&&i+2<bars.length&&b.high>price&&
      (!visited||Math.abs(b.high/visited.price-1)>0.0015)&&[-2,-1,1,2].every(k=>b.high>bars[i+k].high));
    const peak=peaks.sort((a,b)=>a.high-b.high)[0];
    if(peak)target={price:peak.high,source:'TOPO_15M_ESTIMADO',seenAt:peak.marketCloseTimeMs+1};
  }
  if(w.paperStructuralSurfVersion===2 && !poolTarget && !bookTarget && macro?.references?.length){
    const nearest=macro.references[0];
    if(!target||nearest.price<target.price)target=nearest;
  }
  const prior=map.get(expected-frame), next=map.get(expected);
  const rejection=w.partialStage>=2&&visited&&prior&&next&&prior.marketOpenTimeMs>=visited.at&&
    prior.close<visited.price&&next.close<prior.low&&price<prior.low
    ? {level:visited.price,broken:prior.low,confirmedAt:next.marketCloseTimeMs+1} : null;
  // Only a *new* crossing of a previously observed firm wall can advance
  // Liq2. Estimated pools and historical peaks are context, not fill evidence.
  const partial2=w.paperStructuralSurfVersion===2&&w.partialStage===1&&visited&&
    visited.at!==prev.visited?.at&&visited.price>w.liq1&&visited.price<w.liq2&&
    price>=visited.price?{price:visited.price,at:visited.at,source:'BOOK_USDM'}:null;
  return {target,bookTarget,poolTarget,lowerTarget:lowerPool||lowerBook,lowerPool,lowerBook,visited,rejection,partial2};
}
// Native eAssets observations only: never use compact matrix defaults or
// the historical Timeline as if a row had been known before receipt.
function readNativeSurfContext(row,asOfMs){
  const read=k=>{const v=row?.[k];return (typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v))?Number(v):null};
  return {asOfMs:Number.isSafeInteger(asOfMs)?asOfMs:null,
    ema:Object.fromEntries(['1m','5m','15m','1D'].map(tf=>[tf,read('ema_trend:'+tf)])),
    oi5:read('oi:5m'),oiTrend5:read('oi_trend:5m'),lsr5:read('lsr:5m'),btc5:read('exp_btc:5m'),
    trades1:read('trades_minute:1m')};
}
function readMacroSurf(stream,symbol,price,now,native,hour=null){
  const references=[];
  for(const tf of ['1h','4h']){
    const f=FRAME[tf], expected=Math.floor(now/f)*f-f;
    const map=new Map((tf==='1h'&&hour?hour:(stream?.closedWindow(symbol,tf,48,now)||[]))
      .filter(b=>exactRow(b,symbol,tf,now)&&(tf==='1h'?valid1h:validMacro).has(b.marketTransport)&&b.marketObservedAtMs>b.marketCloseTimeMs)
      .map(b=>[b.marketOpenTimeMs,b]));
    const bars=[];for(let t=expected;bars.length<48&&map.has(t);t-=f)bars.push(map.get(t));
    bars.reverse();
    for(let i=2;i+2<bars.length;i++){
      const b=bars[i];
      if(b.high>price && [-2,-1,1,2].every(k=>b.high>bars[i+k].high))
        references.push({price:b.high,source:'TOPO_'+tf.toUpperCase()+'_ESTIMADO',seenAt:bars[i+2].marketCloseTimeMs+1});
    }
  }
  references.sort((a,b)=>a.price-b.price);
  const fresh=Number.isSafeInteger(native?.asOfMs)&&native.asOfMs<=now&&now-native.asOfMs<=120000;
  return {mode:'CONTEXT_ONLY',observedAt:now,referenceSource:'BINANCE_USDM_CLOSED_PIVOTS',references:references.slice(0,4),
    eassets:fresh?native:null};
}
module.exports={runnerDiagnostics,partialsVerified,readNativeSurfContext,readMacroSurf,exactExitTape,readStructuralExitTape,closedSurfStructure,readSurfStructure,closedMacroSurfStructure,readMacroSurfStructure,proposeTrail,proposeTrailDecision,selectMacroRunner,recoveredHourlyRange,proposeAdaptiveStair,advanceLiquiditySurf};

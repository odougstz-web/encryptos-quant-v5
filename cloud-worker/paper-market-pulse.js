'use strict';
// Independent market-wide public observation. NEVER selects, vetoes, sizes,
// opens or manages a PAPER position. Rolling 24h ticker != completed daily bar.
const {createHash}=require('node:crypto');
const rosterSeed=require('./paper-market-roster.snapshot.json');
const {createTickerSampler}=require('./paper-market-ticker-ws');
const PATH='paper_market_pulse_v1/history',MIN=60000,HOUR=60*MIN;
const REFRESH=5*MIN,FRESH=8*MIN,RING=49,MAX_ROSTER=1200,MAX_LEADERS=32;
const symbolOk=s=>typeof s==='string'&&s.length<=40&&/^[\p{L}\p{N}]+USDT$/u.test(s);
const n=x=>typeof x==='number'||typeof x==='string'&&x.trim()?Number(x):NaN;
const round=x=>Math.round(x*100)/100;
const median=a=>{const s=[...a].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2;};
const hash=xs=>createHash('sha256').update([...xs].sort().join('\n')).digest('hex').slice(0,20);
function aggregateTicker(tickers,roster,at){
 if(!Number.isSafeInteger(at)||!Array.isArray(roster)||roster.length>MAX_ROSTER||!Array.isArray(tickers)||tickers.length>5000)return null;
 const wanted=new Set(roster.filter(symbolOk));
 if(wanted.size<100||!wanted.has('BTCUSDT'))return null;
 const seen=new Set(),rows=new Map();
 for(const raw of tickers){
  const s=raw?.symbol;if(!wanted.has(s))continue;if(seen.has(s)){rows.delete(s);continue;}seen.add(s);
  const t=n(raw.closeTime),o=n(raw.openTime),open=n(raw.openPrice),high=n(raw.highPrice),low=n(raw.lowPrice),last=n(raw.lastPrice),vol=n(raw.quoteVolume),trades=n(raw.count);
  if(![t,o].every(Number.isSafeInteger)||t>at+1000||at-t>3*MIN||Math.abs(t-o-24*HOUR)>3*MIN||
   ![open,high,low,last].every(x=>Number.isFinite(x)&&x>0)||low>Math.min(open,last)||high<Math.max(open,last)||
   !Number.isFinite(vol)||vol<0||!Number.isSafeInteger(trades)||trades<0)continue;
  rows.set(s,{symbol:s,ret:round((last/open-1)*100),openHigh:round((high/open-1)*100),fromHigh:round((last/high-1)*100),quoteVol:vol,trades});
 }
 // Missing / non-trading data is not bearish or quiet.
 if(!rows.has('BTCUSDT')||rows.size/wanted.size<.95)return null;
 const alts=[...rows.values()].filter(x=>x.symbol!=='BTCUSDT');
 const sorted=alts.slice().sort((a,b)=>b.ret-a.ret||a.symbol.localeCompare(b.symbol));
 const topHigh=alts.slice().sort((a,b)=>b.openHigh-a.openHigh||a.symbol.localeCompare(b.symbol))[0];
 const leaders=sorted.filter(x=>x.ret>=20);
 return {rows,summary:{version:1,observedAt:at,rosterSize:wanted.size,observed:rows.size,
   cohort:hash([...rows.keys()]),rosterHash:hash([...wanted]),missing:[...wanted].filter(s=>!rows.has(s)),coveragePct:round(rows.size/wanted.size*100),
   btcRet:rows.get('BTCUSDT').ret,positivePct:round(100*alts.filter(x=>x.ret>0).length/alts.length),
   medianRet:round(median(alts.map(x=>x.ret))),close20:leaders.length,close30:alts.filter(x=>x.ret>=30).length,
   close40:alts.filter(x=>x.ret>=40).length,openHigh150:alts.filter(x=>x.openHigh>=150).length,
   openHigh1000:alts.filter(x=>x.openHigh>=1000).length,topHigh:{symbol:topHigh.symbol,pct:topHigh.openHigh},
   top3:sorted.slice(0,3).map(x=>({symbol:x.symbol,pct:x.ret})),
   leaders:leaders.slice(0,MAX_LEADERS).map(x=>x.symbol),quoteVolume:Math.round(alts.reduce((a,b)=>a+b.quoteVol,0))}};
}
function validSummary(s,at){
 return s?.version===1&&Number.isSafeInteger(s.observedAt)&&s.observedAt<=at&&s.observedAt>=at-48*HOUR&&
  /^[0-9a-f]{20}$/.test(s.cohort)&&Number.isSafeInteger(s.rosterSize)&&s.rosterSize>=100&&s.rosterSize<=MAX_ROSTER&&
  Number.isSafeInteger(s.observed)&&s.observed/s.rosterSize>=.95&&s.observed<=s.rosterSize&&
  ['close20','close30','close40','openHigh150','openHigh1000'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<s.observed)&&
  [s.positivePct,s.medianRet,s.btcRet,s.quoteVolume,s.coveragePct,s.topHigh?.pct].every(Number.isFinite)&&
  s.positivePct>=0&&s.positivePct<=100&&s.quoteVolume>=0&&symbolOk(s.topHigh?.symbol)&&
  Array.isArray(s.top3)&&s.top3.length===3&&s.top3.every(x=>symbolOk(x.symbol)&&Number.isFinite(x.pct))&&
  Array.isArray(s.leaders)&&s.leaders.length===Math.min(s.close20,MAX_LEADERS)&&s.leaders.every(symbolOk);
}
function historyWindow(history,at){
 const h=(Array.isArray(history)?history:[]).filter(s=>validSummary(s,at)).sort((a,b)=>a.observedAt-b.observedAt);
 const clean=s=>({version:s.version,observedAt:s.observedAt,rosterSize:s.rosterSize,observed:s.observed,cohort:s.cohort,
  coveragePct:s.coveragePct,btcRet:s.btcRet,positivePct:s.positivePct,medianRet:s.medianRet,
  close20:s.close20,close30:s.close30,close40:s.close40,openHigh150:s.openHigh150,openHigh1000:s.openHigh1000,
  topHigh:{symbol:s.topHigh.symbol,pct:s.topHigh.pct},top3:s.top3.map(x=>({symbol:x.symbol,pct:x.pct})),leaders:[...s.leaders],quoteVolume:s.quoteVolume,
  ...(typeof s.rosterHash==='string'&&/^[0-9a-f]{20}$/.test(s.rosterHash)&&Array.isArray(s.missing)&&s.missing.length===s.rosterSize-s.observed&&s.missing.every(symbolOk)?{rosterHash:s.rosterHash,missing:[...s.missing]}:{}),
  ...(Number.isSafeInteger(s.rosterObservedAt)?{rosterObservedAt:s.rosterObservedAt,rosterFreshness:s.rosterFreshness==='FRESH'?'FRESH':'CACHED'}:{}),
  ...(['PUBLIC_WS','PUBLIC_REST'].includes(s.transport)?{transport:s.transport}:{})});
 const by=new Map(h.map(s=>[Math.floor(s.observedAt/HOUR),clean(s)]));
 return [...by.values()].slice(-RING);
}
function classifyPulse(s,history){
 if(!s)return {mode:'SHADOW_ONLY',status:'UNAVAILABLE',state:'UNAVAILABLE',reason:'MARKET_TICKER_UNAVAILABLE'};
 const comparable=x=>x.cohort===s.cohort||s.rosterHash&&x.rosterHash===s.rosterHash&&
  Array.isArray(s.missing)&&Array.isArray(x.missing)&&s.missing.length<=s.rosterSize*.01&&x.missing.length<=x.rosterSize*.01&&(s.missing.length+x.missing.length>0);
 const hist=historyWindow(history,s.observedAt).filter(x=>comparable(x)&&x.observedAt<s.observedAt);
 const prev=hist.filter(x=>s.observedAt-x.observedAt>=5.5*HOUR&&s.observedAt-x.observedAt<=7.5*HOUR).sort((a,b)=>Math.abs(s.observedAt-a.observedAt-6*HOUR)-Math.abs(s.observedAt-b.observedAt-6*HOUR))[0];
 const bounded=Boolean(prev&&prev.cohort!==s.cohort);
 const newLeaders=prev&&prev.close20<=MAX_LEADERS&&s.close20<=MAX_LEADERS?s.leaders.filter(x=>!prev.leaders.includes(x)&&(!bounded||!prev.missing.includes(x))):null;
 const lost=prev&&newLeaders?prev.leaders.filter(x=>!s.leaders.includes(x)&&(!bounded||!s.missing.includes(x))):null;
 const missing=bounded?s.missing.length:0;
 // When the rosters agree but a few quotes are missing, compare only
 // provable membership changes and worst-case breadth bounds.
 const upperPositive=bounded?(s.positivePct*(s.observed-1)+100*missing)/(s.rosterSize-1):s.positivePct;
 const lowerPriorPositive=bounded?prev.positivePct*(prev.observed-1)/(prev.rosterSize-1):prev?.positivePct;
 let state='SELECTIVE_EXPANSION';
 if(prev&&prev.close20>=10&&s.close20+missing<=.7*prev.close20&&upperPositive<=lowerPriorPositive-8)state='COOLING_AFTER_BREADTH';
 else if(s.close20>=10)state='BROAD_EXPANSION';
 else if(prev&&s.close20>=2&&prev.close20>=2&&newLeaders?.length>=2&&lost?.length>=1&&newLeaders.length/(s.close20+missing)>=.4)state='ROTATION';
 else if(s.close20<=1)state=s.topHigh.pct>=40?'SELECTIVE_SPIKE':s.observed===s.rosterSize?'QUIET':'COVERAGE_LIMITED_SELECTIVE';
 const lastMega=[...hist,s].filter(x=>x.openHigh150>0).at(-1);
 const lastExtreme=[...hist,s].filter(x=>x.openHigh1000>0).at(-1);
 const {leaders,...summary}=s;
 return {mode:'SHADOW_ONLY',status:'OBSERVED',state,source:'BINANCE_USDM_ROLLING_24H_TICKER',...summary,
  reference6h:prev?{observedAt:prev.observedAt,close20:prev.close20,positivePct:prev.positivePct,quoteVolume:prev.quoteVolume,comparisonMode:bounded?'BOUNDED_MISSING_1PCT':'EXACT_COHORT'}:null,
  newLeaderCount:newLeaders?.length??null,lostLeaderCount:lost?.length??null,
  lastMega150ObservedAt:lastMega?.observedAt??null,lastExtreme1000ObservedAt:lastExtreme?.observedAt??null};
}
function createMarketPulse({universe,read,write,fetchImpl=globalThis.fetch,clock=Date.now,wsSampler=null,fallbackRoster=null}={}){
 let last=null,history=[],restored=false,attempt=null,inFlight=null,lastStoredHour=null,status='WARMING',stopped=false;
 const unavailable=reason=>({mode:'SHADOW_ONLY',status:reason,state:'UNAVAILABLE'});
 function snapshot(at=clock()){
  if(!last)return unavailable(status);
  if(at<last.summary.observedAt||at-last.summary.observedAt>FRESH)return unavailable('STALE_OR_FUTURE');
  return classifyPulse(last.summary,history);
 }
 function candidate(symbol,at=clock()){
  const ctx=snapshot(at);if(ctx.status!=='OBSERVED')return {...ctx,hourBrt:new Date(at-3*HOUR).getUTCHours()};
  const row=last.rows.get(symbol);
  // Compact candidate receipt. This is a context tag, not an entry score.
  return {mode:ctx.mode,status:ctx.status,state:ctx.state,observedAt:ctx.observedAt,coveragePct:ctx.coveragePct,
   close20:ctx.close20,close30:ctx.close30,positivePct:ctx.positivePct,btcRet:ctx.btcRet,
   openHigh150:ctx.openHigh150,lastMega150ObservedAt:ctx.lastMega150ObservedAt,
   transport:ctx.transport??null,rosterFreshness:ctx.rosterFreshness??null,hourBrt:new Date(at-3*HOUR).getUTCHours(),
   candidateRet:row?.ret??null,candidateOpenHigh:row?.openHigh??null,candidateFromHigh:row?.fromHigh??null};
 }
 function refresh(){
  const at=clock();if(stopped||inFlight||attempt!==null&&at-attempt<REFRESH)return inFlight;
  const live=universe?.(),seed=fallbackRoster===true?rosterSeed:fallbackRoster;
  const fallback=seed?.source==='BINANCE_USDM_EXCHANGE_INFO'&&Number.isSafeInteger(seed.observedAt)&&at>=seed.observedAt&&at-seed.observedAt<=7*24*HOUR?seed:null;
  const u=live||fallback;if(!u||!Array.isArray(u.symbols)){status='ROSTER_UNAVAILABLE';return null;}
  attempt=at;
  inFlight=(async()=>{try{
   if(!restored){restored=true;try{history=historyWindow(await read?.(),clock());lastStoredHour=history.length?Math.floor(history.at(-1).observedAt/HOUR):null;}catch{}}
   let x=null,transport=null,received=clock();
   try{
    const res=await fetchImpl('https://fapi.binance.com/fapi/v1/ticker/24hr',{signal:AbortSignal.timeout(8000),redirect:'error'});
    if(res.ok){const ticker=await res.json();received=clock();x=aggregateTicker(ticker,u.symbols,received);transport='PUBLIC_REST';}
    else status='TICKER_HTTP_'+res.status;
   }catch{status='TICKER_UNAVAILABLE';}
   if(stopped)return;
   if(!x&&wsSampler){status='WS_SAMPLING';const ticker=await wsSampler.sample(u.symbols);received=clock();x=aggregateTicker(ticker,u.symbols,received);transport='PUBLIC_WS';}
   if(stopped)return;
   if(!x){if(wsSampler||status==='WARMING')status='LOW_OR_INVALID_COVERAGE';return;}
   x.summary.transport=transport;
   if(Number.isSafeInteger(u.observedAt)){x.summary.rosterObservedAt=u.observedAt;x.summary.rosterFreshness=live?'FRESH':'CACHED';}
   last=x;status='OBSERVED';
   const hour=Math.floor(received/HOUR);
   if(hour!==lastStoredHour){
    const next=historyWindow([...history,x.summary],received);
    history=next;
    try{await write?.(next);lastStoredHour=hour;}catch{/* Fail isolated; next cadence retries. */}
   }
  }catch{status='TICKER_UNAVAILABLE';}finally{inFlight=null;}})();return inFlight;
 }
 return {refresh,snapshot,candidate,close:()=>{stopped=true;wsSampler?.close();}};
}
module.exports={PATH,aggregateTicker,classifyPulse,historyWindow,createMarketPulse,createTickerSampler};

// Combine observations on the decision clock; no second parallel decision.
// Missing OI / LSR / candle data stays null. BTC regime is the existing
// worker's label; native relative returns are independently clock-aligned.
function combineMarketContext({pulse,symbol,now,stream,radar,btcRegime}={}){
 const {confirmed}=require('./paper-agent-context');
 const code=x=>typeof x==='string'&&/^[A-Z0-9_:-]+$/.test(x)&&x.length<=65?x:null;
 const finite=x=>Number.isFinite(x)?x:null;
 const sign=x=>Number.isFinite(x)?x>0?'UP':x<0?'DOWN':'FLAT':null;
 const a=radar?.structureAudit||{},ctx=radar?.learningContext;
 const at=Number.isSafeInteger(now)&&radar?.symbol===symbol&&radar.ts===now;
 const exact=x=>at&&x?.symbol===symbol&&x.asOfMs===now;
 const nativeClock=(sym,tf,count)=>{
  if(!at)return null;
  const step=tf==='15m'?15*MIN:HOUR;
  const allowed=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE',
   'BINANCE_USDM_FINAL_5M_AGGREGATE','BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_FINAL_15M_AGGREGATE']);
  const rows=confirmed(stream?.closedWindow?.(sym,tf,count,now)||[],sym,tf,now,allowed);
  if(rows.length!==count||rows.at(-1).marketCloseTimeMs+1!==Math.floor(now/step)*step)return null;
  return round((rows.at(-1).close/rows[0].open-1)*100);
 };
 const btcMicro=nativeClock('BTCUSDT','15m',1),coinMicro=nativeClock(symbol,'15m',1);
 const btc15=nativeClock('BTCUSDT','15m',4),coin15=nativeClock(symbol,'15m',4);
 const btc4=nativeClock('BTCUSDT','1h',4),coin4=nativeClock(symbol,'1h',4);
 const liq=exact(a.liquidationWave)?a.liquidationWave:exact(a.contextV1?.liquidationWave)?a.contextV1.liquidationWave:null;
 const p=liq?.positioning,native=p?.native,ea=p?.eassets;
 const nativeFresh=Number.isSafeInteger(native?.end)&&native.end<=now&&now-native.end<=30*MIN;
 const eFresh=Number.isSafeInteger(ea?.oiWindow?.sourceBatchMs)&&ea.oiWindow.sourceBatchMs<=now&&now-ea.oiWindow.sourceBatchMs<=2*MIN;
 const oi=nativeFresh&&Number.isFinite(native.oiDeltaUnits)?sign(native.oiDeltaUnits):eFresh?code(ea.oiChange):null;
 const lsr=nativeFresh&&Number.isFinite(native.lsrDeltaPct)?sign(native.lsrDeltaPct):eFresh?code(ea.lsrTrend):null;
 const observedShort=liq?.source==='USD_M_FORCE_ORDER_SAMPLE'&&liq.stage==='UPPER_SWEEP_OBSERVED_ACCEPTED'&&liq.accepted===true&&Number.isFinite(liq.nearShortUsd)&&liq.nearShortUsd>0;
 const micro=at&&a.microGate?.at===now?a.microGate:null;
 const op=exact(a.operationalStructure)?a.operationalStructure:null;
 const macro=exact(a.macroCycle)?a.macroCycle:null;
 const buyer=exact(ctx)&&ctx.close1mMs===Math.floor(now/MIN)*MIN&&Number.isFinite(ctx.buyShare)?round(ctx.buyShare*100):null;
 const validPulse=pulse?.status==='OBSERVED'&&Number.isSafeInteger(pulse.observedAt)&&pulse.observedAt<=now&&now-pulse.observedAt<=FRESH;
 const relative1h=btc15!==null&&coin15!==null?round(coin15-btc15):null;
 const relative4h=btc4!==null&&coin4!==null?round(coin4-btc4):null;
 const box=code(micro?.box?.state|| (exact(ctx)?ctx.box?.state:null));
 const microState=code(micro?.micro?.state|| (exact(ctx)?ctx.microAcceptance?.state:null));
 const accepted=micro?.independent===true||['ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO'].includes(microState)||box==='ABOVE';
 const macroState=code(macro?.state),dominant=code(macro?.dominant?.state);
 const macroEvents=at&&a.contextV1?.asOfMs===now?a.contextV1.structure:null;
 const dominantFrames=macro?.dominant?.symbol===symbol&&macro.dominant.asOfMs===now?macro.dominant.frames:null;
 const macroAdverse=['1h','4h'].some(tf=>['FALSE_BREAK','INVALIDATION'].includes(macroEvents?.[tf]))||
  (dominantFrames?.['4h']?.state==='POST_WAVE_DECLINE'&&dominantFrames?.['1d']?.state==='POST_WAVE_DECLINE');
 const proof={collective:validPulse?pulse.state:null,btc:{regimeReported:code(btcRegime?.code),return15m:btcMicro,return1h:btc15,return4h:btc4},
  relative:{return15m:btcMicro!==null&&coinMicro!==null?round(coinMicro-btcMicro):null,return1h:relative1h,return4h:relative4h,return24h:validPulse&&finite(pulse.candidateRet)!==null&&finite(pulse.btcRet)!==null?round(pulse.candidateRet-pulse.btcRet):null},
  structure:{phase:exact(ctx)?code(ctx.phase):null,box,micro:microState,emaMicro:code(micro?.ema),macro:macroState,dominant,
    events:macroEvents?Object.fromEntries(['15m','1h','4h','1d'].map(tf=>[tf,code(macroEvents[tf])])):null,
    dominantFrames:dominantFrames?Object.fromEntries(['1h','4h','1d'].map(tf=>[tf,code(dominantFrames[tf]?.state)])):null,
    operations:op?Object.fromEntries(['15m','1h','4h'].map(tf=>[tf,code(op.frames?.[tf]?.state)])):null},
  demand:{buyerPct:buyer,tpsRatioReported:exact(ctx)?finite(ctx.tps):null,oi,lsr,positioningSource:nativeFresh?code(native.source):eFresh?'EASSETS_5M_WINDOW':null,
    liquidation:code(liq?.stage),observedAcceptedShort:observedShort,nearShortUsd:liq?finite(liq.nearShortUsd):null}};
 let watch='CONTEXT_MIXED';
 if(!validPulse||!at)watch='CONTEXT_UNAVAILABLE';
 else if(observedShort&&relative1h!==null&&relative1h>0)watch='RELATIVE_SHORT_LIQUIDATION_ACCEPTED';
 else if(accepted&&macroAdverse)watch='REVIEW_MICRO_AGAINST_MACRO';
 else if(accepted&&relative1h!==null&&relative1h>0&&buyer!==null&&buyer>=55&&oi==='UP')watch='RELATIVE_DEMAND_ACCEPTED';
 else if(['COOLING_AFTER_BREADTH','SELECTIVE_SPIKE','SELECTIVE_EXPANSION'].includes(pulse.state)&&
   ['NO_CROSS','RETURNED','TOUCHED'].includes(box)&&micro?.independent===false&&
   buyer!==null&&buyer<50&&relative1h!==null&&relative1h<=0&&!observedShort)watch='REVIEW_WEAK_RELATIVE_REBOUND';
 return {version:1,mode:'SHADOW_ONLY',asOfMs:at?now:null,watch,proof};
}
module.exports.combineMarketContext=combineMarketContext;

'use strict';
// Independent market-wide public observation. NEVER selects, vetoes, sizes,
// opens or manages a PAPER position. Rolling 24h ticker != completed daily bar.
const {createHash}=require('node:crypto');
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
   cohort:hash([...rows.keys()]),coveragePct:round(rows.size/wanted.size*100),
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
  topHigh:{symbol:s.topHigh.symbol,pct:s.topHigh.pct},top3:s.top3.map(x=>({symbol:x.symbol,pct:x.pct})),leaders:[...s.leaders],quoteVolume:s.quoteVolume});
 const by=new Map(h.map(s=>[Math.floor(s.observedAt/HOUR),clean(s)]));
 return [...by.values()].slice(-RING);
}
function classifyPulse(s,history){
 if(!s)return {mode:'SHADOW_ONLY',status:'UNAVAILABLE',state:'UNAVAILABLE',reason:'MARKET_TICKER_UNAVAILABLE'};
 const hist=historyWindow(history,s.observedAt).filter(x=>x.cohort===s.cohort&&x.observedAt<s.observedAt);
 const prev=hist.filter(x=>s.observedAt-x.observedAt>=5.5*HOUR&&s.observedAt-x.observedAt<=7.5*HOUR).sort((a,b)=>Math.abs(s.observedAt-a.observedAt-6*HOUR)-Math.abs(s.observedAt-b.observedAt-6*HOUR))[0];
 const newLeaders=prev&&prev.close20<=MAX_LEADERS&&s.close20<=MAX_LEADERS?s.leaders.filter(x=>!prev.leaders.includes(x)):null;
 const lost=prev&&newLeaders?prev.leaders.filter(x=>!s.leaders.includes(x)):null;
 let state='SELECTIVE_EXPANSION';
 if(prev&&prev.close20>=10&&s.close20<=.7*prev.close20&&s.positivePct<=prev.positivePct-8)state='COOLING_AFTER_BREADTH';
 else if(s.close20>=10)state='BROAD_EXPANSION';
 else if(prev&&s.close20>=2&&prev.close20>=2&&newLeaders?.length>=2&&lost?.length>=1&&newLeaders.length/s.close20>=.4)state='ROTATION';
 else if(s.close20<=1)state=s.topHigh.pct>=40?'SELECTIVE_SPIKE':'QUIET';
 const lastMega=[...hist,s].filter(x=>x.openHigh150>0).at(-1);
 const lastExtreme=[...hist,s].filter(x=>x.openHigh1000>0).at(-1);
 const {leaders,...summary}=s;
 return {mode:'SHADOW_ONLY',status:'OBSERVED',state,source:'BINANCE_USDM_ROLLING_24H_TICKER',...summary,
  reference6h:prev?{observedAt:prev.observedAt,close20:prev.close20,positivePct:prev.positivePct,quoteVolume:prev.quoteVolume}:null,
  newLeaderCount:newLeaders?.length??null,lostLeaderCount:lost?.length??null,
  lastMega150ObservedAt:lastMega?.observedAt??null,lastExtreme1000ObservedAt:lastExtreme?.observedAt??null};
}
function createMarketPulse({universe,read,write,fetchImpl=globalThis.fetch,clock=Date.now}={}){
 let last=null,history=[],restored=false,attempt=null,inFlight=null,lastStoredHour=null,status='WARMING';
 const unavailable=reason=>({mode:'SHADOW_ONLY',status:reason,state:'UNAVAILABLE'});
 function snapshot(at=clock()){
  if(!last)return unavailable(status);
  if(at<last.summary.observedAt||at-last.summary.observedAt>FRESH)return unavailable('STALE_OR_FUTURE');
  return classifyPulse(last.summary,history);
 }
 function candidate(symbol,at=clock()){
  const ctx=snapshot(at);if(ctx.status!=='OBSERVED')return ctx;
  const row=last.rows.get(symbol);
  // Compact candidate receipt. This is a context tag, not an entry score.
  return {mode:ctx.mode,status:ctx.status,state:ctx.state,observedAt:ctx.observedAt,coveragePct:ctx.coveragePct,
   close20:ctx.close20,close30:ctx.close30,positivePct:ctx.positivePct,btcRet:ctx.btcRet,
   openHigh150:ctx.openHigh150,lastMega150ObservedAt:ctx.lastMega150ObservedAt,
   candidateRet:row?.ret??null,candidateOpenHigh:row?.openHigh??null,candidateFromHigh:row?.fromHigh??null};
 }
 function refresh(){
  const at=clock();if(inFlight||attempt!==null&&at-attempt<REFRESH)return inFlight;
  const u=universe?.();if(!u||!Array.isArray(u.symbols))return null;
  attempt=at;
  inFlight=(async()=>{try{
   if(!restored){restored=true;try{history=historyWindow(await read?.(),clock());lastStoredHour=history.length?Math.floor(history.at(-1).observedAt/HOUR):null;}catch{}}
   const res=await fetchImpl('https://fapi.binance.com/fapi/v1/ticker/24hr',{signal:AbortSignal.timeout(8000),redirect:'error'});
   if(!res.ok){status='TICKER_HTTP_'+res.status;return;}
   const ticker=await res.json(),received=clock();const x=aggregateTicker(ticker,u.symbols,received);
   if(!x){status='LOW_OR_INVALID_COVERAGE';return;}last=x;status='OBSERVED';
   const hour=Math.floor(received/HOUR);
   if(hour!==lastStoredHour){
    const next=historyWindow([...history,x.summary],received);
    history=next;
    try{await write?.(next);lastStoredHour=hour;}catch{/* Fail isolated; next cadence retries. */}
   }
  }catch{status='TICKER_UNAVAILABLE';}finally{inFlight=null;}})();return inFlight;
 }
 return {refresh,snapshot,candidate};
}
module.exports={PATH,aggregateTicker,classifyPulse,historyWindow,createMarketPulse};

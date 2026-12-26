'use strict';
// PAPER diagnostics only. All timestamps are UTC milliseconds.
const {partialsVerified}=require('./paper-structural-surf');
const {eventAt}=require('../js/strategy/wyckoff-candle-events');
const MS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const min=(a,k)=>Math.min(...a.map(x=>x[k]));
const max=(a,k)=>Math.max(...a.map(x=>x[k]));
function closed(stream,symbol,tf,now,limit=48){
  const step=MS[tf],end=Math.floor(now/step)*step;
  const rows=stream?.closedWindow?.(symbol,tf,limit,now)||[];
  if(!Array.isArray(rows)||!rows.every((r,i)=>r.marketSource==='BINANCE_USDM'&&r.marketSymbol===symbol&&r.marketTf===tf&&
    r.marketOpenTimeMs===end-(rows.length-i)*step&&r.marketCloseTimeMs===r.marketOpenTimeMs+step-1&&
    r.marketObservedAtMs>r.marketCloseTimeMs&&r.marketObservedAtMs<=now&&
    [r.low,r.open,r.close,r.high].every(x=>Number.isFinite(x)&&x>0)&&
    r.low<=Math.min(r.open,r.close)&&r.high>=Math.max(r.open,r.close)))return [];
  return rows;
}
function describe(rows){
  if(rows.length<8)return null;
  const [prev,b]=rows.slice(-2),box=rows.slice(-20,-2);
  const high=max(box,'high'),low=min(box,'low');
  let event='RANGE';
  if(b.close<low)event='INVALIDATION';
  else if(prev.close>high&&b.close<=high)event='FALSE_BREAK';
  else if(b.low<low&&b.close>=low)event='SWEEP';
  else if(prev.close>high&&b.close>high)event=b.low<=high?'DEFENDED_RETEST':'ACCEPTED';
  else if(b.close>high)event='BREAK_PENDING';
  else if(b.high>high)event='FALSE_BREAK';
  const pivots={low:[],high:[]};
  for(let i=2;i<rows.length-2;i++){
    for(const k of ['low','high']){
      const v=rows[i][k],sign=k==='low'?1:-1;
      if([-2,-1,1,2].every(d=>sign*(rows[i+d][k]-v)>0))
        pivots[k].push({value:v,at:rows[i].marketOpenTimeMs,confirmedAt:rows[i+2].marketCloseTimeMs+1});
    }
  }
  const support=pivots.low.filter(p=>rows.every(x=>x.marketOpenTimeMs<=p.at||x.low>p.value)).at(-1);
  const swing=k=>pivots[k].slice(-2).map(p=>p.value);
  const rising=k=>swing(k)[1]>swing(k)[0];
  // A new leg can mature before it revisits the previous macro ceiling.
  // Two consecutive higher highs, higher lows and closes on final bars.
  const leg=['low','high','close'].every(k=>rows.at(-3)[k]<prev[k]&&prev[k]<b[k]);
  return {event,high,low,count:rows.length,at:b.marketCloseTimeMs+1,close:b.close,
    highs:swing('high'),lows:swing('low'),support:support??null,
    ltb:swing('high')[1]<swing('high')[0]?pivots.high.slice(-2):null,
    lta:rising('low')?pivots.low.slice(-2):null,
    rangePct:(high-low)/low*100,
    recovered:prev.close<low&&b.close>=low,
    expanding:leg||['DEFENDED_RETEST','ACCEPTED'].includes(event)||(rising('low')&&rising('high')&&b.close>prev.close),
    activityUp:b.volume>prev.volume,wyckoff:eventAt(rows,rows.length-1)?.type??null};
}
function readWave(stream,symbol,now,prior=null){
  const frames={};
  for(const tf of Object.keys(MS)){
    const rows=closed(stream,symbol,tf,now);
    frames[tf]=describe(rows);
    if(tf==='1h'&&frames[tf]){
      const btc=closed(stream,'BTCUSDT',tf,now);
      frames[tf].relativeBtc=btc.length>=2?rows.at(-1).close/rows.at(-2).close-btc.at(-1).close/btc.at(-2).close:null;
    }
  }
  const micro=frames['1m'],q=frames['15m'];
  // Keep the higher clock through a corrective candle. Its own loss of
  // structure is recorded before considering a new wave.
  const mature=['4h','1h'].find(k=>frames[k]?.expanding);
  const retained=prior?.symbol===symbol&&prior.now<=now&&prior.state!=='INVALIDATION'&&
    ['4h','1h'].includes(prior.tf)?prior.tf:null;
  const tf=retained&&(!mature||MS[retained]>MS[mature])?retained:mature||'15m';
  const frame=frames[tf];
  let state='IGNITION';
  if(!micro||!q||!frames['1d']||!frames['4h']||!frames['1h']||!frames['5m'])state='UNAVAILABLE';
  else if(frame.event==='INVALIDATION')state='INVALIDATION';
  else if(q.event==='FALSE_BREAK'&&micro.event==='INVALIDATION')state='EXHAUSTION';
  else if(['SWEEP','DEFENDED_RETEST','INVALIDATION'].includes(q.event)||micro.event==='SWEEP')state='PULLBACK';
  else if(['PULLBACK','RESUMPTION'].includes(prior?.state)&&micro.expanding)state='RESUMPTION';
  else if(tf!=='15m')state='SUSTAINED';
  else if(q.expanding)state='EXPANSION';
  return {schema:'PAPER_WAVE_V1',symbol,now,tf,state,frames};
}
// A previously promoted stop remains binding. No micro fallback on missing macro data.
function shadowPlan(w,wave,pools,price){
  const frame=wave.frames[wave.tf],p=frame?.support;
  const fresh=pools?.source==='BINANCE_USDM'&&pools.status==='ESTIMATED'&&Array.isArray(pools.upper)&&pools.symbol===wave.symbol&&pools.model==='USDM_COHORT_V2'&&
    pools.generatedAt<=wave.now&&wave.now-pools.generatedAt<900000;
  const upper=fresh?pools.upper.filter(z=>z.price>price):[];
  const proposal={symbol:wave.symbol,now:wave.now,tf:wave.tf,state:wave.state,stop:w.stop,nextZone:upper[0]?.price??null};
  if(w.symbol!==wave.symbol||!partialsVerified(w,wave.now)||!['SUSTAINED','EXPANSION','RESUMPTION'].includes(wave.state)||!p||
    !(p.at>=w.partials?.[0]?.at&&p.confirmedAt<=wave.now&&p.value<price))return proposal;
  return {...proposal,stop:Math.max(w.stop,p.value*0.9995),pivot:p};
}
module.exports={MS,closed,describe,readWave,shadowPlan};

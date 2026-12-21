'use strict';

// Observation only. Never used by the original funnel, entry or exit decisions.
const MIN = 60000, BUCKET = 5 * MIN;
const FRAME = {'1m': MIN, '5m': 5 * MIN, '15m': 15 * MIN};
const SRC = new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_FINAL_1M_AGGREGATE','BINANCE_USDM_RECORDER_WS']);
function tape(rows, symbol, tf, now) {
  const step = FRAME[tf], expected = Math.floor(now / step) * step - step;
  const map = new Map((Array.isArray(rows) ? rows : []).slice(-65).filter(b =>
    b?.marketSource === 'BINANCE_USDM' && b.marketSymbol === symbol && b.marketTf === tf &&
    SRC.has(b.marketTransport) && Number.isSafeInteger(b.marketOpenTimeMs) &&
    b.marketOpenTimeMs > 0 && b.marketOpenTimeMs % step === 0 &&
    b.marketCloseTimeMs === b.marketOpenTimeMs + step - 1 &&
    Number.isSafeInteger(b.marketObservedAtMs) && b.marketCloseTimeMs < b.marketObservedAtMs &&
    b.marketObservedAtMs <= now && Number.isSafeInteger(b.observedTrades) && b.observedTrades >= 0 &&
    [b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0) &&
    b.low <= Math.min(b.open,b.close) && b.high >= Math.max(b.open,b.close))
    .map(b=>[b.marketOpenTimeMs,b]));
  const out = [];
  for(let at=expected;out.length<64&&map.has(at);at-=step) out.push(map.get(at));
  return out.reverse();
}
const floor = rows=>Math.min(...rows.map(b=>b.low));
const ceiling = rows=>Math.max(...rows.map(b=>b.high));
const end = b=>b.marketCloseTimeMs+1;
function median(items) {
  const xs=[...items].sort((a,b)=>a-b),i=xs.length>>1;
  return xs.length%2 ? xs[i] : (xs[i-1]+xs[i])/2;
}

function observeSweep({symbol, one, five, quarter, now}) {
  const m=tape(one,symbol,'1m',now), f=tape(five,symbol,'5m',now), q=tape(quarter,symbol,'15m',now);
  if(m.length<13||f.length<5||q.length<13) return {stage:'WARMUP'};
  const recent=m.at(-1), seenUntil=end(recent);
  const candidates=[];
  for(let i=Math.max(12,q.length-18);i<q.length;i++){
    const box=q.slice(i-12,i), hi=ceiling(box), lo=floor(box), upper=q[i];
    if(upper.high<=hi || !(hi>lo))continue;
    const back=q.slice(i,i+4).find(b=>b.close>=lo&&b.close<=hi);
    if(!back)continue;
    const lows=m.filter(b=>b.marketOpenTimeMs>=end(back)&&b.marketOpenTimeMs<end(back)+3*60*MIN);
    for(let j=0;j<lows.length;j++){
      const d=lows[j], downAt=end(d);
      if(d.low>=lo || floor(lows.slice(Math.max(0,j-5),j+1))<d.low)continue;
      const recovery=lows.slice(j,j+7).find(b=>b.close>lo);
      if(!recovery){
        if(seenUntil-downAt<=7*MIN)candidates.push({stage:'SWEPT',rank:1,at:downAt,lo,hi,upperAt:end(upper),downAt,defended:d.low});
        continue;
      }
      const recoveredAt=end(recovery);
      if(floor(lows.slice(j,lows.indexOf(recovery)+1))<d.low)continue;
      if(m.some(b=>b.marketOpenTimeMs>=recoveredAt&&b.low<d.low))continue;
      if(seenUntil-recoveredAt>45*MIN)continue;
      const row={stage:'RECLAIMED',rank:2,at:recoveredAt,lo,hi,upperAt:end(upper),downAt,defended:d.low,recoveredAt,
        macroAccepted:recent.close>hi};
      for(let n=12;n<m.length;n++){
        const b=m[n];
        if(b.marketOpenTimeMs<recoveredAt+5*MIN || b.marketOpenTimeMs>recoveredAt+45*MIN)continue;
        if(seenUntil-end(b)>30*MIN)continue;
        const bs=f.filter(c=>end(c)<=b.marketOpenTimeMs).slice(-5);
        if(bs.length!==5 || end(bs.at(-1))!==Math.floor(b.marketOpenTimeMs/BUCKET)*BUCKET)continue;
        const trigger=ceiling(bs);
        if(b.open>trigger || b.close<=trigger)continue;
        const base=median(m.slice(n-12,n).map(c=>c.observedTrades)), ratio=base>0?b.observedTrades/base:0;
        if(ratio<1.2)continue;
        Object.assign(row,{stage:'RESUMED',rank:3,at:end(b),confirmationAt:end(b),trigger,confirmationPrice:b.close,activity:Math.round(ratio*100)/100});
        break;
      }
      candidates.push(row);
    }
  }
  // Prefer a recent, intact and more advanced structure, not a later isolated wick.
  const picked=candidates.sort((a,b)=>b.rank-a.rank || b.at-a.at || b.upperAt-a.upperAt || a.defended-b.defended)[0];
  if(!picked)return {stage:'IDLE'};
  const {rank,...context}=picked;
  return {...context, candleAt:seenUntil};
}

function projectSweepContext({top10,top5,stream,now}) {
  if(!stream)return null;
  const universe=Object.create(null);
  for(const [k,rows] of [['rank10',top10],['rank5',top5]]){
    (rows||[]).slice(0,k==='rank10'?10:5).forEach((r,i)=>{
      const sym=r?.symbol;if(!/^[A-Z0-9]{1,25}USDT$/.test(sym||''))return;
      (universe[sym]??={})[k]=i+1;
    });
  }
  const bySymbol={};
  for(const [symbol,ranks] of Object.entries(universe)){
    const read=tf=>stream.window(symbol,tf,65,now);
    bySymbol[symbol]={...ranks,...observeSweep({symbol,one:read('1m'),five:read('5m'),quarter:read('15m'),now})};
  }
  return {version:1,mode:'OBSERVATION_ONLY',market:'BINANCE_USDM',asOf:now,bySymbol};
}

function makeSweepArchive(write) {
  let lastSignature=null, busy=false;
  return async (context,cycle)=>{
    if(!context||busy)return;
    const slot=Math.floor(context.asOf/BUCKET);
    const bySymbol=Object.fromEntries(Object.entries(context.bySymbol).filter(([,r])=>['SWEPT','RECLAIMED','RESUMED'].includes(r.stage)));
    if(!Object.keys(bySymbol).length)return;
    const signature=JSON.stringify([slot,Object.entries(bySymbol).map(([sym,r])=>[sym,r.at,r.stage,r.rank10,r.rank5])]);
    if(signature===lastSignature)return;
    busy=true;
    try{
      if(await write('paper_sweep_context_v1/'+(slot%576), 'PUT', {...context,cycle,bySymbol}))lastSignature=signature;
    }catch(_){/* observability must not interfere with Paper */}
    finally{busy=false;}
  };
}
module.exports={observeSweep,projectSweepContext,makeSweepArchive};

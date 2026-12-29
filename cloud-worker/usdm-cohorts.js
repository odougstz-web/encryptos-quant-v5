(function(root){
'use strict';
const Q=900000;
const number=x=>x==null||String(x).trim()===''||!Number.isFinite(+x)?null:+x;
const available=x=>Array.isArray(x)?x:[];
// OI is a net stock. An increase is a proxy for formation, never a side,
// liquidation price or executable size. Each TF is a separate projection.
function cohorts({symbol,source,bars,oi,lsr,fund,now}){
  const result={symbol,source,model:'USDM_COHORT_V2',isEstimated:true,generatedAt:now,
    status:'UNAVAILABLE',upper:[],lower:[],recent:[],coverage:{},latest:null};
  if(source!=='BINANCE_USDM'||!Number.isSafeInteger(now)||!/^([A-Z0-9]+)USDT$/.test(symbol))return result;
  function series(data,key='timestamp'){
    return new Map(available(data).filter(x=>x?.symbol===symbol&&Number.isSafeInteger(x[key])&&x[key]<=now)
      .sort((a,b)=>a[key]-b[key]).map(x=>[x[key],x]));
  }
  const interests=series(oi),ratios=series(lsr),rates=series(fund,'fundingTime');
  // Native positions are a separate source from the optional heatmap.
  // Valid adjacent official snapshots can establish OI units even when
  // kline/funding data are blocked; do not fabricate a liquidity cohort.
  const ends=[...interests.keys()].filter(t=>t%Q===0&&now-t<2*Q).reverse();
  for(const end of ends){
    const a=number(interests.get(end-Q)?.sumOpenInterest),b=number(interests.get(end)?.sumOpenInterest);
    if(!(a>0&&b>0))continue;
    const oldLsr=number(ratios.get(end-Q)?.longShortRatio),newLsr=number(ratios.get(end)?.longShortRatio);
    const ratioKnown=oldLsr>0&&newLsr>0;
    result.positioningLatest={source:ratioKnown?'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR':'BINANCE_USDM_OI_CONTRACTS',
      tf:'15m',start:end-Q,end,deltaUnits:b-a,oiDeltaPct:(b/a-1)*100,
      lsrDeltaPct:ratioKnown?(newLsr/oldLsr-1)*100:null,lsr:newLsr>0?newLsr:null};
    break;
  }
  result.positioningStatus=result.positioningLatest?'OBSERVED_NATIVE_POSITIONING':'UNAVAILABLE';
  // Reuse the same already-fetched 15m observations at exact hourly
  // boundaries. No extra exchange request, no notional substitution.
  // Retain enough recent anchors to select the hour actually available
  // before a decision even when the collector straddles an hour boundary.
  const H=3600000;
  result.positioningPath=[];
  for(let end=Math.floor(now/H)*H;end>=Math.floor(now/H)*H-3*H;end-=H){
    const points=[0,1,4,24].map(hours=>{
      const at=end-hours*H;
      return {at,oi:number(interests.get(at)?.sumOpenInterest),lsr:number(ratios.get(at)?.longShortRatio)};
    });
    if(points.every(p=>p.oi>0&&p.lsr>0))result.positioningPath.push({end,points});
  }
  result.positioningPathStatus=result.positioningPath.length?'OBSERVED_NATIVE_HOURLY_PATH':'UNAVAILABLE';


  // Already fetched via official settled funding history; no extra call.
  result.fundingSettlements=Array.isArray(fund)?[...rates.values()].flatMap(r=>{
    const rate=number(r.fundingRate),markPrice=number(r.markPrice);
    return rate!==null&&markPrice>0?[{fundingTime:r.fundingTime,rate,markPrice}]:[];
  }).slice(-50):null;
  const map=new Map();
  for(const r of available(bars)){
    if(!Array.isArray(r)||!Number.isSafeInteger(r[0])||r[0]%Q||r[6]!==r[0]+Q-1||r[6]>=now)continue;
    const [open,high,low,close,volume,buy]=[1,2,3,4,7,10].map(i=>number(r[i]));
    if([open,high,low,close].every(v=>v>0)&&low<=Math.min(open,close)&&high>=Math.max(open,close)&&
      volume!==null&&volume>=0&&buy!==null&&buy>=0&&buy<=volume)map.set(r[0],{open,high,low,close,volume,buy});
  }
  const tape=[];
  for(let t=Math.floor(now/Q)*Q-Q;map.has(t);t-=Q)tape.unshift({...map.get(t),t});
  result.coverage={bars:tape.length,oiAt:[...interests.keys()].at(-1)??null,
    lsrAt:[...ratios.keys()].at(-1)??null,fundingAt:[...rates.keys()].at(-1)??null};
  const zones=[];
  for(const [tf,n] of Object.entries({'15m':1,'1h':4,'4h':16,'1d':96})){
    for(let i=n-1;i<tape.length;i++){
      const end=tape[i].t+Q;
      if(end%(n*Q))continue;
      const a=interests.get(end-n*Q),b=interests.get(end);
      if(![a,b].every(x=>number(x?.sumOpenInterest)>0&&number(x?.sumOpenInterestValue)>0))continue;
      const rows=tape.slice(i+1-n,i+1),volume=rows.reduce((s,x)=>s+x.volume,0);
      const rate=[...rates.values()].reverse().find(x=>x.fundingTime<=end&&end-x.fundingTime<=86400000);
      const oldLsr=number(ratios.get(end-n*Q)?.longShortRatio),newLsr=number(ratios.get(end)?.longShortRatio);
      const info={tf,end,deltaUnits:+b.sumOpenInterest-a.sumOpenInterest,deltaValue:+b.sumOpenInterestValue-a.sumOpenInterestValue,
        oiDeltaPct:(+b.sumOpenInterest/+a.sumOpenInterest-1)*100,
        lsrDeltaPct:oldLsr>0&&newLsr>0?(newLsr/oldLsr-1)*100:null,
        lsr:number(ratios.get(end)?.longShortRatio),funding:number(rate?.fundingRate),fundingAt:rate?.fundingTime??null,
        volume,takerShare:volume?rows.reduce((s,x)=>s+x.buy,0)/volume:null};
      if(n===1)result.latest=info;
      if(info.deltaUnits<=0)continue;
      for(const side of ['upper','lower']){
        const up=side==='upper',price=up?Math.max(...rows.map(x=>x.high)):Math.min(...rows.map(x=>x.low));
        const z={...info,price,side,state:'UNVISITED'};
        for(let j=i+1;j<tape.length;j++){
          const c=tape[j];
          if(up?c.high>=price:c.low<=price){
            z.touchedAt??=c.t+Q;
            z.state='TOUCHED';
            if(up?c.close>price:c.close<price){z.state='INVALIDATED';z.invalidatedAt=c.t+Q;break;}
          }
        }
        zones.push(z);
      }
    }
  }
  if(!result.latest||now-result.latest.end>=2*Q)return result;
  result.status='ESTIMATED';
  for(const side of ['upper','lower']){
    const active=zones.filter(z=>z.side===side&&z.state==='UNVISITED');
    // Retain nearest and distant references on each horizon without summing overlapping cohorts.
    for(const tf of ['15m','1h','4h','1d']){
      const sorted=active.filter(z=>z.tf===tf).sort((a,b)=>(a.price-b.price)*(side==='upper'?1:-1));
      result[side].push(...new Set([...sorted.slice(0,2),...sorted.slice(-1)]));
    }
    result[side].sort((a,b)=>(a.price-b.price)*(side==='upper'?1:-1));
  }
  result.recent=zones.filter(z=>z.touchedAt).sort((a,b)=>b.touchedAt-a.touchedAt).slice(0,4);
  return result;
}
const cache=new Map();
async function loadCohorts(symbol,get,now=Date.now()){
  const key=Math.floor(now/Q),old=cache.get(symbol);
  if(old?.key===key&&old.expires>now)return old.value;
  const value=(async()=>{
    const [bars,oi,lsr,fund]=await Promise.all([
      'fapi/v1/klines?interval=15m&limit=500','futures/data/openInterestHist?period=15m&limit=500',
      'futures/data/globalLongShortAccountRatio?period=15m&limit=500','fapi/v1/fundingRate?limit=50'
    ].map(async path=>{try{return await get('https://fapi.binance.com/'+path+'&symbol='+encodeURIComponent(symbol));}catch{return null;}}));
    return cohorts({source:'BINANCE_USDM',symbol,bars,oi,lsr,fund,now:Date.now()});
  })();
  if(cache.size>=80)cache.delete(cache.keys().next().value);
  const record={key,value,expires:now+Q};
  cache.set(symbol,record);
  const r=await value;
  if(r.status==='UNAVAILABLE'||r.latest.end<key*Q)record.expires=now+60000;
  return r;
}
const api={cohorts,loadCohorts};
if(typeof module==='object'&&module.exports)module.exports=api;else root.EncryptosUsdmCohorts=api;
})(typeof globalThis==='object'?globalThis:this);

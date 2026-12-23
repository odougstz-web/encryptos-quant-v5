(function(root){
  'use strict';
  const num=v=>(typeof v==='number'||typeof v==='string'&&v.trim())?Number(v):NaN;
  const positive=v=>Number.isFinite(v)&&v>0;
  const validSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
  const age=(at,ts,max)=>Number.isSafeInteger(ts)&&at-ts>=0&&at-ts<=max;
  // Aggregate visible LIMIT orders, never infer stop or liquidation positions.
  function bookContext(symbol,raw,now=Date.now(),source='USD_M_DEPTH500_REST'){
    if(!validSymbol(symbol)||!['USD_M_DEPTH500_REST','USD_M_DEPTH20_WS'].includes(source))return null;
    const ts=num(raw?.T??raw?.t),limit=source==='USD_M_DEPTH500_REST'?500:20;
    if(!age(now,ts,15000))return null;
    const side=(rows,dir)=>{
      if(!Array.isArray(rows)||!rows.length||rows.length>limit)return null;
      const m=new Map();
      for(const pair of rows){
        if(!Array.isArray(pair))return null;
        const [p,q]=pair.map(num);
        if(!positive(p)||!positive(q)||!positive(p*q)||m.has(p))return null;
        m.set(p,q);
      }
      return [...m].sort((a,b)=>dir*(a[0]-b[0]));
    };
    const bids=side(raw.bids,-1),asks=side(raw.asks,1);
    if(!bids||!asks||bids[0][0]>=asks[0][0])return null;
    const mid=(bids[0][0]+asks[0][0])/2;
    const buckets=rows=>{
      const m=new Map();
      for(const [p,q] of rows){
        const index=Math.floor(Math.abs(p/mid-1)*200+1e-9);
        const bucket=m.get(index)||{low:p,high:p,usd:0,levels:0,largestPrice:p,largestUsd:0};
        const usd=p*q;
        bucket.low=Math.min(bucket.low,p);bucket.high=Math.max(bucket.high,p);
        bucket.usd+=usd;bucket.levels++;
        if(usd>bucket.largestUsd){bucket.largestUsd=usd;bucket.largestPrice=p;}
        m.set(index,bucket);
      }
      return [...m.values()].sort((a,b)=>b.usd-a.usd).slice(0,5).map(b=>({...b,usd:Math.round(b.usd),largestUsd:Math.round(b.largestUsd)}));
    };
    return {symbol,ts,source,mid,bidLevels:bids.length,askLevels:asks.length,
      low:bids.at(-1)[0],high:asks.at(-1)[0],bids:buckets(bids),asks:buckets(asks)};
  }
  // Sampled forceOrder events; coverage is strictly since the last connection.
  function liquidationWindows(events,connectedAt,now=Date.now()){
    if(!Number.isSafeInteger(connectedAt)||connectedAt>now||connectedAt<=0)return null;
    const rows=(Array.isArray(events)?events:[]).filter(e=>Number.isSafeInteger(e.ts)&&e.ts>=connectedAt&&e.ts<=now&&positive(e.usd)&&['LONG_LIQ','SHORT_LIQ'].includes(e.side));
    const windows=[1,5,15].map(minutes=>{
      const selected=rows.filter(e=>now-e.ts<=minutes*60000);
      const sum=side=>Math.round(selected.filter(e=>e.side===side).reduce((s,e)=>s+e.usd,0));
      return {minutes,coverageSec:Math.min(minutes*60,Math.max(0,Math.floor((now-connectedAt)/1000))),count:selected.length,longsUsd:sum('LONG_LIQ'),shortsUsd:sum('SHORT_LIQ')};
    });
    return {source:'USD_M_FORCE_ORDER_SAMPLE',ts:now,connectedAt,windows,lastAt:rows.length?Math.max(...rows.map(e=>e.ts)):null};
  }
  function cohortContext(symbol,pool,price,now=Date.now()){
    if(!validSymbol(symbol)||pool?.symbol!==symbol||pool.model!=='USDM_COHORT_V2'||pool.source!=='BINANCE_USDM'||pool.status!=='ESTIMATED'||pool.isEstimated!==true||
       !age(now,pool.generatedAt,900000)||!positive(price)||!age(now,pool.latest?.end,1800000))return null;
    const zones=(side)=>{
      const input=Array.isArray(pool[side])?pool[side]:[];
      return input.filter(z=>z?.side===side&&z.state==='UNVISITED'&&positive(z.price)&&positive(z.deltaUnits)&&
        ['15m','1h','4h','1d'].includes(z.tf)&&Number.isSafeInteger(z.end)&&z.end<=now&&(side==='upper'?z.price>price:z.price<price))
        .sort((a,b)=>side==='upper'?a.price-b.price:b.price-a.price).slice(0,5)
        .map(z=>({price:z.price,tf:z.tf,end:z.end,deltaUnits:z.deltaUnits,deltaValue:Number.isFinite(z.deltaValue)?z.deltaValue:null}));
    };
    return {mode:'ESTIMATED_OI_REGIONS',source:'BINANCE_USDM',model:pool.model,ts:pool.generatedAt,upper:zones('upper'),lower:zones('lower')};
  }
  function createRestBookReader({fetcher=globalThis.fetch,now=Date.now}={}){
    const cache=new Map();let blockedUntil=0,active=0;
    function read(symbol){
      if(!validSymbol(symbol))return Promise.resolve(null);
      const at=now(),old=cache.get(symbol);
      if(old?.pending)return old.pending;
      if(at<blockedUntil||active>=2||typeof fetcher!=='function'||old&&at-old.at<12000)return Promise.resolve(old?.book||null);
      active++;
      const record={at,book:old?.book||null,pending:null};
      cache.set(symbol,record);
      if(cache.size>35)for(const [k,v] of cache)if(k!==symbol&&!v.pending){cache.delete(k);break;}
      record.pending=Promise.resolve().then(()=>fetcher('https://fapi.binance.com/fapi/v1/depth?symbol='+encodeURIComponent(symbol)+'&limit=500',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)}))
        .then(async response=>{
          if(!response.ok){if([418,429,451].includes(response.status))blockedUntil=now()+300000;return null;}
          return bookContext(symbol,await response.json(),now());
        }).then(book=>{if(book)record.book=book;return book;}).catch(()=>null)
        .finally(()=>{record.pending=null;active--;});
      return record.pending;
    }
    return {read,peek:s=>{const b=cache.get(s)?.book;return b&&age(now(),b.ts,15000)?b:null;}};
  }
  const api={bookContext,liquidationWindows,cohortContext,createRestBookReader,age};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.EncryptosLiquidityContext=api;
})(typeof globalThis==='object'?globalThis:this);

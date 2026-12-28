'use strict';
// Native public USD-M contract filters. No account endpoint or order submission.
const fallback=require('./paper-usdm-order-rules.snapshot.json');
const TTL=7*86400000;
function parse(info,at){
  const rows={};
  for(const s of info?.symbols||[]){
    if(s.status!=='TRADING'||s.quoteAsset!=='USDT'||s.contractType!=='PERPETUAL')continue;
    const m=s.filters?.find(f=>f.filterType==='MARKET_LOT_SIZE');
    const n=s.filters?.find(f=>f.filterType==='MIN_NOTIONAL');
    if(!m||!n)continue;
    const row=[Number(m.minQty),Number(m.maxQty),Number(m.stepSize),Number(n.notional)];
    if(row.every(x=>Number.isFinite(x)&&x>0))rows[s.symbol]=row;
  }
  return {source:'BINANCE_USDM_EXCHANGE_INFO',observedAt:at,rows};
}
function createRules({fetchImpl=globalThis.fetch,clock=Date.now,seed=fallback}={}){
  let cached=seed,attempt=0,busy=null;
  const refresh=()=>{
    const now=clock();
    if(busy||attempt&&now-attempt<3600000)return busy;
    attempt=now;
    busy=(async()=>{try{
      const response=await fetchImpl('https://fapi.binance.com/fapi/v1/exchangeInfo',{signal:AbortSignal.timeout(8000)});
      if(!response.ok)return;
      const next=parse(await response.json(),clock());
      if(Object.keys(next.rows).length)cached=next;
    }catch{}finally{busy=null;}})();
    return busy;
  };
  const get=symbol=>{
    const now=clock(),age=now-Number(cached?.observedAt),row=cached?.rows?.[symbol];
    if(cached?.source!=='BINANCE_USDM_EXCHANGE_INFO'||!(age>=0&&age<=TTL)||!Array.isArray(row)||row.length!==4||!row.every(x=>Number.isFinite(x)&&x>0))return null;
    return {source:cached.source,observedAt:cached.observedAt,minQty:row[0],maxQty:row[1],stepSize:row[2],minNotional:row[3]};
  };
  // Read-only active USD-M roster, shared with the independent context observer.
  const universe=()=>{const age=clock()-Number(cached?.observedAt);
    return cached?.source==='BINANCE_USDM_EXCHANGE_INFO'&&age>=0&&age<=2*3600000
      ?{observedAt:cached.observedAt,symbols:Object.keys(cached.rows||{})}:null;};
  return {refresh,get,universe};
}
module.exports={parse,createRules};

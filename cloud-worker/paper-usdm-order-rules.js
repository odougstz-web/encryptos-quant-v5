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
// The project publishes verified copies of official public metadata. This
// fallback changes neither the source timestamp nor the seven-day safety TTL.
const PROJECT_SNAPSHOT='https://raw.githubusercontent.com/odougstz-web/encryptos-quant-v5/main/cloud-worker/paper-usdm-order-rules.snapshot.json';
function validRow(row){return Array.isArray(row)&&row.length===4&&row.every(x=>Number.isFinite(x)&&x>0)&&row[0]<=row[1];}
function createRules({fetchImpl=globalThis.fetch,clock=Date.now,seed=fallback}={}){
  let cached=seed,attempt=0,busy=null,lastRefreshStatus='NOT_ATTEMPTED',projectRefreshStatus='NOT_ATTEMPTED',transport='BUNDLED_SNAPSHOT';
  const complete=next=>{
    if(next?.source!=='BINANCE_USDM_EXCHANGE_INFO'||!Number.isSafeInteger(next.observedAt)||!next.rows||Array.isArray(next.rows))return false;
    const age=clock()-next.observedAt,entries=Object.entries(next.rows);
    return age>=0&&age<=TTL&&entries.length>0&&entries.length>=Math.ceil(Object.keys(cached?.rows||{}).length*0.8)&&
      entries.every(([symbol,row])=>/^[\p{L}0-9]+USDT$/u.test(symbol)&&validRow(row));
  };
  const refresh=()=>{
    const now=clock();
    if(busy||attempt&&now-attempt<3600000)return busy;
    attempt=now;
    busy=(async()=>{
      try{
        const response=await fetchImpl('https://fapi.binance.com/fapi/v1/exchangeInfo',{signal:AbortSignal.timeout(8000)});
        if(response.ok){
          const next=parse(await response.json(),clock());
          if(complete(next)){cached=next;lastRefreshStatus='OK';transport='BINANCE_DIRECT';return;}
          lastRefreshStatus='INCOMPLETE';
        }else lastRefreshStatus='HTTP_'+response.status;
      }catch{lastRefreshStatus='FETCH_FAILED';}
      // Do not reissue the Binance request through a proxy. Read a previously
      // verified, timestamped public snapshot from the project's own repository.
      try{
        const response=await fetchImpl(PROJECT_SNAPSHOT,{signal:AbortSignal.timeout(8000),cache:'no-store'});
        if(!response.ok){projectRefreshStatus='HTTP_'+response.status;return;}
        const next=await response.json();
        if(!complete(next)){projectRefreshStatus='INVALID_OR_EXPIRED';return;}
        if(next.observedAt<=Number(cached?.observedAt)){projectRefreshStatus='NO_NEWER_SNAPSHOT';return;}
        cached=next;transport='PROJECT_SNAPSHOT';projectRefreshStatus='OK';
      }catch{projectRefreshStatus='FETCH_FAILED';}
    })().finally(()=>{busy=null;});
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
  const status=()=>{
    const now=clock(),observedAt=Number(cached?.observedAt),age=now-observedAt;
    const valid=cached?.source==='BINANCE_USDM_EXCHANGE_INFO'&&Number.isFinite(age)&&age>=0&&age<=TTL&&Object.keys(cached?.rows||{}).length>0;
    const expiresAt=Number.isFinite(observedAt)?observedAt+TTL:null;
    return {state:!valid?'EXPIRED_OR_UNAVAILABLE':expiresAt-now<=2*86400000?'RENEWAL_DUE':'FRESH', observedAt:Number.isFinite(observedAt)?observedAt:null,expiresAt,ageMs:Number.isFinite(age)?age:null,symbols:Object.keys(cached?.rows||{}).length,lastRefreshAttemptAt:attempt||null,lastRefreshStatus,projectRefreshStatus,transport};
  };
  return {refresh,get,universe,status};
}
module.exports={parse,createRules};

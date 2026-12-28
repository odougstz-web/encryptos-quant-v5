'use strict';
// Canonical registry evidence, not a strategy signal. Shared by terminal and
// worker; the original v1.4 classifier and its Alpha-only selection stay intact.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.EncryptosAlphaRegistry=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
const TTL=6*3600000, READ_INTERVAL=300000, RETRY_INTERVAL=3600000;
const LEGACY_NON_ALPHA_BASES=new Set('BTC ETH BNB SOL XRP ADA DOGE TRX AVAX LINK DOT MATIC POL LTC BCH SHIB UNI ATOM XLM ETC FIL HBAR ICP APT ARB OP NEAR VET MKR AAVE GRT ALGO SAND MANA AXS EOS THETA XTZ EGLD FLOW CHZ CRV SNX COMP ZEC DASH NEO IOTA KAVA RUNE INJ SUI SEI TIA FET RNDR RENDER WLD PEPE BONK FLOKI WIF ORDI STX IMX GALA LDO DYDX GMX PENDLE ENA JUP PYTH JTO STRK ZK TON NOT JASMY ENS'.split(' '));
const URLS={
  futures:'https://fapi.binance.com/fapi/v1/exchangeInfo',
  spot:'https://data-api.binance.vision/api/v3/exchangeInfo',
  alpha:'https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list',
  alphaMirror:'https://web3.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list'
};
const asKeys=value=>Array.isArray(value)?value:value&&typeof value==='object'?Object.keys(value).filter(k=>value[k]):null;
const validKey=(v,base)=>typeof v==='string'&&(base?/^[A-Z0-9]{1,32}$/:/^[A-Z0-9]{1,32}USDT$/).test(v);
const sanitizeBase=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const cleanBase=s=>String(s||'').replace(/(USDT|USDC|BUSD|FDUSD)$/,'').replace(/^(1000000|100000|10000|1000|100)/,'');
function parsePanelRegistry(pkg,now){
  if(!pkg||typeof pkg!=='object'||!Number.isSafeInteger(pkg.updatedAt)||pkg.updatedAt<=0||pkg.updatedAt>now)return null;
  const read=(key,base)=>{
    let list=asKeys(pkg[key]);
    // Firebase drops empty collections. Missing collections are only allowed
    // for complete v2 receipts (whose counts distinguish empty from missing),
    // or historical legacy packages with an explicitly present array.
    if(list===null){
      if(pkg.schema==='encryptos.alpha-registry.v2'&&pkg.sourceCounts?.membership?.[key]===0)return new Set();
      return null;
    }
    if(list.length>5000)return null;
    // The pre-v2 canonical panel serialized a literal quote-only USDT
    // sentinel into both contract lists. The previous worker ignored it.
    // Restore the exact valid legacy membership without claiming freshness.
    // A v2 receipt must remain fully strict (including declared counts).
    if(pkg.schema===undefined&&pkg.source==='bapi-alpha+fapi'&&!base)
      list=list.filter(x=>x!=='USDT');
    if(list.some(x=>typeof x!=='string'||!validKey(x.toUpperCase(),base)))return null;
    const set=new Set(list.map(x=>x.toUpperCase()));
    if(pkg.schema==='encryptos.alpha-registry.v2'&&pkg.sourceCounts?.membership?.[key]!==set.size)return null;
    return set;
  };
  const officialBases=read('officialBases',true),perpOnlySyms=read('perpOnlySyms',false),alphaSubTypeSyms=read('alphaSubTypeSyms',false);
  if(!officialBases||!perpOnlySyms||!alphaSubTypeSyms||(!officialBases.size&&!perpOnlySyms.size&&!alphaSubTypeSyms.size))return null;
  const onboardMap=new Map(Object.entries(pkg.onboardMap||{}).filter(([s,t])=>validKey(s,false)&&Number.isSafeInteger(t)&&t>0&&t<=now));
  const verified=pkg.schema==='encryptos.alpha-registry.v2'&&pkg.verification==='COMPLETE'
    &&pkg.sourceCounts?.futures>20&&pkg.sourceCounts?.spot>50&&pkg.sourceCounts?.alpha>20
    &&pkg.sourceCounts?.onboard===onboardMap.size&&officialBases.size>0;
  if(pkg.schema==='encryptos.alpha-registry.v2'&&!verified)return null;
  return {officialBases,perpOnlySyms,alphaSubTypeSyms,onboardMap,verified,registryUpdatedAt:pkg.updatedAt,
    registryOrigin:typeof pkg.source==='string'?pkg.source.slice(0,80):null};
}
function freshness(reg,now){
  if(!reg.loaded)return 'UNAVAILABLE';
  if(!reg.registryUpdatedAt)return reg.source==='FAPI_VISION_FALLBACK'?'UNVERIFIED':'UNAVAILABLE';
  return reg.verified===true&&now-reg.registryUpdatedAt<TTL?'FRESH':'STALE';
}
function applyPanelRegistry(reg,pkg,now){
  const parsed=parsePanelRegistry(pkg,now);
  if(!parsed||reg.registryUpdatedAt&&parsed.registryUpdatedAt<reg.registryUpdatedAt&&!(parsed.verified&&!reg.verified))return false;
  // A verified package must not be replaced by an old-client write with no
  // receipt, even when the old client fabricated a newer timestamp.
  if(reg.verified&&!parsed.verified)return false;
  Object.assign(reg,parsed,{source:'PANEL_FIREBASE',loaded:true,ts:now,lastSharedReadAt:now,lastSharedStatus:'OK'});
  return true;
}
function describeAlphaRegistry(reg,now){
  return {source:reg.source,loaded:reg.loaded,registryUpdatedAt:reg.registryUpdatedAt??null,
    registryAgeMs:reg.registryUpdatedAt?Math.max(0,now-reg.registryUpdatedAt):null,
    freshness:freshness(reg,now),verified:reg.verified===true,refreshStatus:reg.refreshStatus??null,
    lastRefreshAttemptAt:reg.lastRefreshAttemptAt??null,nextRefreshAt:reg.nextRefreshAt??null,
    observedAt:reg.lastSharedReadAt??null,lastSharedStatus:reg.lastSharedStatus??null,registryOrigin:reg.registryOrigin??null,
    officialBases:reg.officialBases.size,perpOnlySymbols:reg.perpOnlySyms.size,alphaSubtypes:reg.alphaSubTypeSyms.size};
}
// Same sources and filters as the Super Painel, but isolated candidate maps:
// one failed or incomplete response cannot modify last known membership.
// Preserve the old worker's initial local classification exactly when
// Firebase has no known membership. Never publish or assign registryUpdatedAt.
function legacyWorkerFallback(futures,spot){
  if(!Array.isArray(futures?.symbols)||!futures.symbols.length)return null;
  const spotBases=new Set(),perpOnlySyms=new Set(),alphaSubTypeSyms=new Set(),onboardMap=new Map();
  for(const s of spot?.symbols||[]){
    if(s?.status==='TRADING'&&s.quoteAsset==='USDT')spotBases.add(cleanBase(String(s.symbol||'').toUpperCase()));
  }
  for(const s of futures.symbols){
    if(s?.contractType!=='PERPETUAL'||s?.status!=='TRADING')continue;
    const sym=String(s.symbol||'').toUpperCase(),base=cleanBase(sym);
    if(spotBases.size>20&&!spotBases.has(base))perpOnlySyms.add(sym);
    if(Array.isArray(s.underlyingSubType)&&s.underlyingSubType.some(t=>/ALPHA|MEME|SEED|NEW/i.test(String(t))))alphaSubTypeSyms.add(sym);
    if(Number(s.onboardDate)>0)onboardMap.set(sym,Number(s.onboardDate));
  }
  return {perpOnlySyms,alphaSubTypeSyms,onboardMap,loaded:true,verified:false,source:'FAPI_VISION_FALLBACK'};
}
async function collectVerifiedRegistry(fetchImpl,now){
  async function get(url){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
    try{
      const response=await fetchImpl(url,{signal:controller.signal,cache:'no-store'});
      if(!response||!response.ok)return {failure:'HTTP_'+(response?.status||'UNAVAILABLE')};
      return {body:await response.json()};
    }catch(_){return {failure:'UNAVAILABLE'};}finally{clearTimeout(timer);}
  }
  const [futures,spot]=await Promise.all([get(URLS.futures),get(URLS.spot)]);
  const fallback=legacyWorkerFallback(futures.body,spot.body);
  if(!Array.isArray(futures.body?.symbols)||!Array.isArray(spot.body?.symbols))
    return {fallback,failure:'EXCHANGE_INFO_INCOMPLETE:'+String(futures.failure||'OK')+':'+String(spot.failure||'OK')};
  const spotBases=new Set(),officialBases=new Set(),perpOnlySyms=new Set(),alphaSubTypeSyms=new Set(),onboardMap={};
  for(const s of spot.body.symbols){
    if(s&&s.status==='TRADING'&&(s.quoteAsset==='USDT'||s.quoteAsset==='USDC')){
      const b=sanitizeBase(s.baseAsset).replace(/^(1000000|100000|10000|1000|100)/,'');
      if(validKey(b,true))spotBases.add(b);
    }
  }
  let futuresCount=0,unsupportedFutures=0;
  for(const s of futures.body.symbols){
    if(!s||s.status!=='TRADING'||s.contractType!=='PERPETUAL'||s.quoteAsset!=='USDT')continue;
    const sym=String(s.symbol||'').toUpperCase(),base=cleanBase(sym);
    if(!validKey(sym,false)||!validKey(base,true)){
      // The execution universe accepts only ASCII USD-M symbols. Real Binance
      // listings may contain Unicode names; exclude only coherent native
      // unsupported instruments, not a malformed/truncated exchange response.
      const nativeBase=String(s.baseAsset||'');
      if(nativeBase && /[^\x00-\x7f]/.test(nativeBase) && sym===nativeBase.toUpperCase()+'USDT'){
        unsupportedFutures++;continue;
      }
      return {fallback,failure:'FUTURES_SYMBOL_INVALID'};
    }
    futuresCount++;
    if(Number.isSafeInteger(Number(s.onboardDate))&&Number(s.onboardDate)>0&&Number(s.onboardDate)<=now)onboardMap[sym]=Number(s.onboardDate);
    if(!spotBases.has(base)&&!LEGACY_NON_ALPHA_BASES.has(base))perpOnlySyms.add(sym);
    if(Array.isArray(s.underlyingSubType)&&/(ALPHA|PRE|MEME|SEED|NEW)/i.test(s.underlyingSubType.join(','))&&!LEGACY_NON_ALPHA_BASES.has(base))alphaSubTypeSyms.add(sym);
  }
  if(futuresCount<=20||unsupportedFutures>Math.max(10,futuresCount*.05)||spotBases.size<=50||Object.keys(onboardMap).length<=20)return {fallback,failure:'EXCHANGE_INFO_PARTIAL'};
  let alpha=await get(URLS.alpha);
  if(!Array.isArray(alpha.body?.data)||alpha.body.data.length<=20)alpha=await get(URLS.alphaMirror);
  if(!Array.isArray(alpha.body?.data)||alpha.body.data.length<=20)return {fallback,failure:'ALPHA_LIST_INCOMPLETE:'+String(alpha.failure||'INVALID')};
  for(const item of alpha.body.data){
    for(const v of [item?.cexCoinName||item?.symbol,item?.symbol]){
      const token=sanitizeBase(v);
      if(validKey(token,true)&&!LEGACY_NON_ALPHA_BASES.has(token))officialBases.add(token);
    }
  }
  if(!officialBases.size)return {fallback,failure:'ALPHA_LIST_EMPTY'};
  const sorted=m=>[...m].sort();
  const pkg={schema:'encryptos.alpha-registry.v2',verification:'COMPLETE',updatedAt:now,source:'bapi-alpha+fapi',
    officialBases:sorted(officialBases),perpOnlySyms:sorted(perpOnlySyms),alphaSubTypeSyms:sorted(alphaSubTypeSyms),
    onboardMap,sourceCounts:{futures:futuresCount,unsupportedFutures,spot:spotBases.size,alpha:alpha.body.data.length,onboard:Object.keys(onboardMap).length,
      membership:{officialBases:officialBases.size,perpOnlySyms:perpOnlySyms.size,alphaSubTypeSyms:alphaSubTypeSyms.size}}};
  return parsePanelRegistry(pkg,now)?{pkg,fallback}:{fallback,failure:'REGISTRY_INVALID'};
}
function sameMembership(a,b,now){
  const x=parsePanelRegistry(a,now),y=parsePanelRegistry(b,now);
  if(!x||!y)return false;
  const equal=(p,q)=>p.size===q.size&&[...p].every(v=>q.has(v));
  return equal(x.officialBases,y.officialBases)&&equal(x.perpOnlySyms,y.perpOnlySyms)&&equal(x.alphaSubTypeSyms,y.alphaSubTypeSyms)&&
    x.onboardMap.size===y.onboardMap.size&&[...x.onboardMap].every(([s,t])=>y.onboardMap.get(s)===t);
}
// ETag protects browser/worker concurrent publication. Never blindly overwrite
// a more recent verified source snapshot; no retry loops on rejection.
async function publishVerifiedRegistry(url,pkg,fetchImpl,now){
  if(!parsePanelRegistry(pkg,now)?.verified)return {status:'INVALID_CANDIDATE'};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
    const r=await fetchImpl(url,{headers:{'X-Firebase-ETag':'true'},cache:'no-store',signal:controller.signal});
    if(!r.ok)return {status:'SHARED_READ_FAILED'};
    const prior=await r.json(),etag=r.headers.get('etag');
    if(!etag)return {status:'SHARED_ETAG_MISSING'};
    const parsed=parsePanelRegistry(prior,now);
    if(parsed?.verified&&parsed.registryUpdatedAt>=pkg.updatedAt)return {status:'ALREADY_FRESH',pkg:prior};
    if(parsed?.verified&&now-parsed.registryUpdatedAt<TTL&&sameMembership(prior,pkg,now))return {status:'UNCHANGED_FRESH',pkg:prior};
    const out=await fetchImpl(url,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':etag},body:JSON.stringify(pkg),signal:controller.signal});
    if(!out.ok)return {status:out.status===412?'CONCURRENT_UPDATE':'PUBLISH_FAILED'};
    const accepted=await out.json();
    if(!parsePanelRegistry(accepted,now)?.verified||accepted.updatedAt!==pkg.updatedAt||!sameMembership(accepted,pkg,now))return {status:'PUBLISH_UNCONFIRMED'};
    return {status:'PUBLISHED',pkg:accepted};
  }catch(_){return {status:'PUBLISH_UNAVAILABLE'};}finally{clearTimeout(timer);}
}
async function refreshRegistry(reg,{now,read,fetchImpl,publish,force=false,allowLegacyFallback=false}){
  if(reg.loading||!force&&reg.lastAttemptAt&&now-reg.lastAttemptAt<READ_INTERVAL)return reg;
  reg.loading=true;reg.lastAttemptAt=now;
  try{
    let shared=null;try{shared=await read();}catch(_){}
    if(!applyPanelRegistry(reg,shared,now))reg.lastSharedStatus=shared?'INVALID_OR_OLDER':'UNAVAILABLE';
    if(!force&&freshness(reg,now)==='FRESH'){reg.refreshStatus='FRESH';return reg;}
    if(reg.nextRefreshAt&&now<reg.nextRefreshAt)return reg;
    reg.lastRefreshAttemptAt=now;reg.nextRefreshAt=now+RETRY_INTERVAL;
    const candidate=await collectVerifiedRegistry(fetchImpl,now);
    if(!candidate.pkg){
      reg.refreshStatus=candidate.failure;
      if(/HTTP_(451|403|429)/.test(candidate.failure))reg.nextRefreshAt=now+TTL;
      if(allowLegacyFallback&&!reg.loaded&&candidate.fallback)Object.assign(reg,candidate.fallback,{ts:now});
      return reg;
    }
    // A major unexplained collapse is suspicious for truncated source data.
    // Never silently replace a known universe on such a response. A provider
    // outage/large delisting is observable and can be rechecked independently.
    if(reg.loaded&&reg.source!=='FAPI_VISION_FALLBACK'&&(candidate.pkg.officialBases.length<reg.officialBases.size*.8||
      reg.onboardMap.size>20&&candidate.pkg.sourceCounts.onboard<reg.onboardMap.size*.8)){
      reg.refreshStatus='SOURCE_COVERAGE_REGRESSION';return reg;
    }
    const receipt=await publish(candidate.pkg);
    reg.refreshStatus=receipt?.status||'PUBLISH_UNCONFIRMED';
    if(receipt?.pkg&&parsePanelRegistry(receipt.pkg,now)?.verified)applyPanelRegistry(reg,receipt.pkg,now);
    else if(allowLegacyFallback&&!reg.loaded&&candidate.fallback)Object.assign(reg,candidate.fallback,{ts:now});
    return reg;
  }catch(_){reg.refreshStatus='REFRESH_UNAVAILABLE';return reg;}finally{reg.loading=false;}
}
return {TTL,READ_INTERVAL,RETRY_INTERVAL,parsePanelRegistry,applyPanelRegistry,describeAlphaRegistry,collectVerifiedRegistry,sameMembership,publishVerifiedRegistry,refreshRegistry};
});

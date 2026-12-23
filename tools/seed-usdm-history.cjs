'use strict';
// One-off public official REST history bootstrap. Run only where this API is accessible.
// Default is dry-run; --publish writes strictly the separate market-history seed node.
const fs=require('node:fs');
const {prepareSeed,SEED_ROOT,REST}=require('../cloud-worker/paper-usdm-backup-reader');
const {RING,STEP}=require('../cloud-worker/paper-usdm-reservoir');
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('../cloud-worker/firebase-write-ack');
const safe=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
async function collectSeed(symbol,fetchImpl=fetch,now=Date.now){
  if(!safe(symbol))throw Error('Invalid USD-M symbol');
  const before=Math.floor(now()/STEP)*STEP;
  const u=new URL('https://fapi.binance.com/fapi/v1/klines');
  u.search=new URLSearchParams({symbol,interval:'5m',endTime:String(before-1),limit:String(RING)});
  const r=await fetchImpl(u,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!r.ok)throw Error('BINANCE_HTTP_'+r.status);
  const seed={schema:1,symbol,tf:'5m',source:REST,capturedAt:now(),rows:await r.json()};
  if(!prepareSeed(seed,symbol,'5m',seed.capturedAt)||seed.rows.length<44)throw Error('UNVERIFIED_OR_INSUFFICIENT_HISTORY');
  return seed;
}
async function main(){
  const publish=process.argv.includes('--publish');
  const val=flag=>process.argv.find(a=>a.startsWith(flag+'='))?.slice(flag.length+1);
  const explicit=(val('--symbols')||'').split(',').filter(safe);
  const out=val('--out');
  const db=new URL(process.env.FIREBASE_DB_URL||'https://encryptos-cloud-default-rtdb.firebaseio.com');
  if(db.protocol!=='https:'||db.username||db.password||db.search||db.hash||!/(\.firebaseio\.com|\.firebasedatabase\.app)$/.test(db.hostname))throw Error('Invalid database HTTPS origin');
  const secret=process.env.FIREBASE_SECRET||'';
  function endpoint(path){
    const u=new URL('/encryptos_v5/'+path+'.json',db);
    if(secret)u.searchParams.set('auth',secret);return u;
  }
  let symbols=explicit;
  if(!symbols.length){
    const r=await fetch(endpoint('standardized_latest'),{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!r.ok)throw Error('Panel HTTP '+r.status);
    const data=await r.json(),at=Date.now();
    if(!Number.isSafeInteger(data?.ts)||data.ts>at||at-data.ts>120000)throw Error('Panel stale: no seed requested');
    symbols=Object.entries(data.coins||{}).filter(([s,c])=>safe(s)&&Number.isInteger(Number(c?.__panelRank))&&Number(c.__panelRank)>=1&&Number(c.__panelRank)<=35).sort((a,b)=>a[1].__panelRank-b[1].__panelRank).map(([s])=>s);
  }
  symbols=[...new Set(symbols)].slice(0,35);
  if(!symbols.length)throw Error('No symbols');
  const items=[];
  // A refused Binance request stops the bootstrap; never route through another host or exchange.
  for(const s of symbols){
    try{items.push(await collectSeed(s));console.log(s,'validated',items.at(-1).rows.length);}
    catch(e){console.error(s,String(e.message||e));if(/BINANCE_HTTP_(451|403|429|418)/.test(e.message))break;}
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  if(out)fs.writeFileSync(out,JSON.stringify(items));
  if(publish){
    if(!items.length)throw Error('No verified seed data to publish');
    // Single atomic market-history update, no config or ledger path is accessible here.
    const changes=Object.fromEntries(items.map(seed=>[seed.symbol+'/5m',seed]));
    const r=await fetch(firebaseRequestUrl(endpoint(SEED_ROOT),'PATCH',ACK_ONLY),{method:'PATCH',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify(changes)});
    if(!r.ok)throw Error('Firebase seed HTTP '+r.status);
    await firebaseSuccessBody(r,ACK_ONLY);
    console.log('Seed write confirmed for',items.length,'symbols; worker receipt still required.');
  }else console.log('Dry run:',items.length,'symbols; no Firebase write.');
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={collectSeed};

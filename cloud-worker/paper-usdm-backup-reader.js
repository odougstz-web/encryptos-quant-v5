'use strict';
// Bounded per-symbol reads. The large market reservoir is never read at its root.
const {toRow,packHistorical}=require('./paper-usdm-stream');
const {ROOT,RING,STEP}=require('./paper-usdm-reservoir');
const SEED_ROOT='paper_usdm_history_seed_v1', REST='BINANCE_USDM_PUBLIC_REST';
const safe=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
function recentCount(snapshots,sym,tf,at){
  const step=tf==='5m'?STEP:0;if(!step)return 0;
  const end=Math.floor(at/step)*step,map=new Set();
  for(const snap of snapshots)for(const p of Object.values(snap||{})){
    if(toRow(p,sym,tf,true,at)&&p[0]>=end-RING*step&&p[0]<end)map.add(p[0]);
  }
  let n=0;for(let t=end-step;map.has(t)&&n<RING;t-=step)n++;
  return n;
}
function prepareSeed(seed,sym,tf,at){
  if(!safe(sym)||tf!=='5m'||seed?.schema!==1||seed.symbol!==sym||seed.tf!==tf||
    seed.source!==REST||!Number.isSafeInteger(seed.capturedAt)||seed.capturedAt>at||
    at-seed.capturedAt>RING*STEP||!Array.isArray(seed.rows)||seed.rows.length>RING)return null;
  const before=Math.floor(seed.capturedAt/STEP)*STEP;
  if(seed.rows.some(r=>!Array.isArray(r)||!Number.isSafeInteger(r[0])||r[0]>=before||r[6]!==r[0]+STEP-1))return null;
  const rows=packHistorical(seed.rows,sym,tf,before,seed.capturedAt);
  if(rows.length!==seed.rows.length)return null;
  return Object.fromEntries(rows.map(p=>[p[0],p]));
}
function createRecorderBackupReader({read,now=Date.now,onLog=()=>{}}){
  const cache=new Map(),pending=new Map();
  async function many(paths){
    const settled=await Promise.allSettled(paths.map(path=>read(path)));
    return settled.flatMap(r=>r.status==='fulfilled'&&r.value&&typeof r.value==='object'?[r.value]:[]);
  }
  const nativeOnly=(snap,tf)=>Object.fromEntries(Object.entries(snap||{}).filter(([,p])=>Array.isArray(p)&&
    (p.length===12||(['1h','4h','1d'].includes(tf)&&p.length===13&&p[12]==='BINANCE_USDM_FINAL_ALIGNED_AGGREGATE'))));
  return async function backupRead(sym,tf,requested=44){
    if(!safe(sym)||!['1m','5m','15m','1h','4h','1d'].includes(tf))return [];
    const key=sym+':'+tf,target=Math.max(1,Math.min(RING,Number(requested)||44));
    const existing=cache.get(key),at=now();
    if(existing&&at-existing.at>=0&&at-existing.at<45000&&existing.target>=target)return existing.rows;
    if(pending.has(key)){
      const result=await pending.get(key);if(result.target>=target)return result.rows;
    }
    const run=(async()=>{
      // First retain existing recorder behavior, then consult reservoir only for a genuine 5m gap.
      const rows=(await many((tf==='1m'?['a']:['a','b']).map(l=>'paper_usdm_recorder_v1/'+l+'/'+sym+'/'+tf))).map(snap=>nativeOnly(snap,tf));
      if(tf==='5m'&&recentCount(rows,sym,tf,now())<target){
        rows.push(...(await many(['a','b'].map(l=>ROOT+'/'+l+'/'+sym+'/'+tf))).map(snap=>nativeOnly(snap,tf)));
        if(recentCount(rows,sym,tf,now())<target){
          const raw=(await many([SEED_ROOT+'/'+sym+'/'+tf]))[0],seed=prepareSeed(raw,sym,tf,now());
          if(seed)rows.push(seed);
        }
      }
      const result={at:now(),target,rows};cache.set(key,result);
      while(cache.size>360)cache.delete(cache.keys().next().value);
      return result;
    })();
    pending.set(key,run);
    try{return (await run).rows;}finally{if(pending.get(key)===run)pending.delete(key);}
  };
}
module.exports={createRecorderBackupReader,prepareSeed,recentCount,SEED_ROOT,REST};

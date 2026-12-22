'use strict';
const {keyFrom,seal,unseal,FRAMES}=require('./timeline-native-archive');
const PREFIX='timeline_native_v1/historical',TF=Object.keys(FRAMES),LIMIT=600;
const VALID=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
function rankSymbols(native,top10,top5){
  const clean=rows=>[...new Set((rows||[]).map(r=>typeof r==='string'?r:r?.symbol).filter(VALID))];
  const n=clean(native).slice(0,35), allowed=new Set(n);
  const ten=clean(top10).filter(s=>allowed.has(s)).slice(0,10);
  const five=clean(top5).filter(s=>allowed.has(s)).slice(0,5);
  return [...new Set([...five,...ten,...n])].map(symbol=>({symbol,priority:five.includes(symbol)?1:ten.includes(symbol)?2:3}));
}
function validRow(r){
  return r&&typeof r.label==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.label)&&
    Number.isSafeInteger(r.observedAt)&&r.observedAt>0&&
    (r.price===null||Number.isFinite(r.price)&&r.price>0)&&
    (r.ema===null||['POSITIVE','NEGATIVE','NEUTRAL'].includes(r.ema))&&
    ['oi','lsr','oiTrend','lsrTrend','trades','expBtc','range'].every(k=>r[k]===null||r[k]===undefined||Number.isFinite(r[k]));
}
function mergeRows(rows){
 const map=new Map();
 for(const r of rows){
  if(!validRow(r))throw Error('invalid Timeline observation');
  const id=r.label+'/'+r.observedAt;
  const clean={label:r.label,observedAt:r.observedAt,price:r.price,ema:r.ema};
  for(const k of ['oi','lsr','oiTrend','lsrTrend','trades','expBtc','range'])clean[k]=r[k]??null;
  if(map.has(id)&&JSON.stringify(map.get(id))!==JSON.stringify(clean))throw Error('conflicting observation');
  map.set(id,clean);
 }
 const labels=[...new Set([...map.values()].map(r=>r.label))].sort().slice(-LIMIT);
 // Keep distinct observed revisions for each retained display label.
 return [...map.values()].filter(r=>labels.includes(r.label)).sort((a,b)=>a.label.localeCompare(b.label)||a.observedAt-b.observedAt);
}
function packHistory(key,symbol,tf,rows,previous=null){
 if(!VALID(symbol)||!TF.includes(tf)||!key)throw Error('invalid Timeline scope');
 const p='historical/'+symbol+'/'+tf;
 let old=[];
 if(previous){
  const data=unseal(key,p,previous);
  if(data.schema!=='encryptos.timeline.history.v1'||data.symbol!==symbol||data.tf!==tf)throw Error('wrong history identity');
  old=data.rows;
 }
 return seal(key,p,{schema:'encryptos.timeline.history.v1',symbol,tf,
  source:'AUTHORIZED_TIMELINE_EXPORT',timestampKind:'DISPLAY_LABEL_NOT_CANDLE_CLOSE',rows:mergeRows([...old,...rows])});
}
function readHistory(key,symbol,doc){
 const out={};
 for(const tf of TF){
  if(!doc?.[tf])continue;
  const d=unseal(key,'historical/'+symbol+'/'+tf,doc[tf]);
  if(d.schema!=='encryptos.timeline.history.v1'||d.symbol!==symbol||d.tf!==tf||
    d.source!=='AUTHORIZED_TIMELINE_EXPORT'||!Array.isArray(d.rows))throw Error('invalid history identity');
  out[tf]=mergeRows(d.rows);
 }
 return out;
}
function summarize(data,asOf){
 const frames={};
 for(const tf of TF){
  const latest=new Map();
  for(const r of data?.[tf]||[]){
    if(r.observedAt>asOf)continue;
    const old=latest.get(r.label);if(!old||r.observedAt>old.observedAt)latest.set(r.label,r);
  }
  const rows=[...latest.values()].sort((a,b)=>a.label.localeCompare(b.label)), last=rows.at(-1);
  const transitions=[];
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];if(a.ema!==null&&b.ema!==null&&a.ema!==b.ema)
      transitions.push({from:a.ema,to:b.ema,previousLabel:a.label,label:b.label,observedAt:Math.max(a.observedAt,b.observedAt)});
  }
  frames[tf]={samples:rows.length,status:rows.length>=LIMIT?'READY':rows.length?'PARTIAL':'MISSING',
    lastLabel:last?.label??null,lastObservedAt:last?.observedAt??null,ema:last?.ema??null,
    transitions:transitions.slice(-3),range:last?.range??null,expBtc:last?.expBtc??null};
 }
 return {mode:'HISTORICAL_CONTEXT_ONLY',frames};
}
function createHistoryQueue({fbRequest,secret,now=Date.now}){
 const key=keyFrom(secret),cache=new Map(),busy=new Set();let plan=[];
 function update(native,ten,five){
  plan=rankSymbols(native,ten,five);
  const active=new Set(plan.map(r=>r.symbol));
  for(const [sym,row] of cache)if(!active.has(sym)&&now()-row.checkedAt>4*3600000)cache.delete(sym);
  // only read the user's private encrypted archive; no provider navigation
  if(!key)return;
  for(const r of plan){
    if(busy.size>=2)break;
    const old=cache.get(r.symbol),ttl=r.priority===1?120000:r.priority===2?300000:900000;
    if(busy.has(r.symbol)||old&&now()-old.checkedAt<ttl)continue;
    busy.add(r.symbol);
    void (async()=>{
      try{
        const encrypted=await fbRequest(PREFIX+'/'+r.symbol,'GET',null,true);
        const data=encrypted===null?{}:readHistory(key,r.symbol,encrypted);
        cache.set(r.symbol,{checkedAt:now(),data,status:Object.keys(data).length?'LOADED':'WAIT_AUTHORIZED_IMPORT'});
      }catch{cache.set(r.symbol,{checkedAt:now(),data:old?.data||null,status:'ARCHIVE_UNAVAILABLE'});}
      finally{busy.delete(r.symbol);}
    })();
  }
 }
 function context(sym,asOf){
   if(!Number.isSafeInteger(asOf))return null;
   const row=cache.get(sym);if(!row?.data||!Object.keys(row.data).length)return null;
   return {...summarize(row.data,asOf),cacheStatus:row.status,checkedAt:row.checkedAt};
 }
 function status(){
  const at=now();
  return {source:'AUTHORIZED_HISTORY_ARCHIVE_ONLY',status:key?'READY_FOR_IMPORT':'DISABLED_NO_PRIVATE_KEY',pending:busy.size,
    rows:plan.map(r=>{const row=cache.get(r.symbol),summary=context(r.symbol,at);
      return {...r,status:!key?'DISABLED_NO_PRIVATE_KEY':busy.has(r.symbol)?'READING_CACHE':row?.status||'QUEUED',
        checkedAt:row?.checkedAt??null,coverage:summary?Object.fromEntries(TF.map(tf=>[tf,summary.frames[tf].samples])):null};})};
 }
 return {update,context,status,idle:async()=>{while(busy.size)await new Promise(r=>setTimeout(r,5));}};
}
module.exports={createHistoryQueue,rankSymbols,packHistory,readHistory,summarize,mergeRows};

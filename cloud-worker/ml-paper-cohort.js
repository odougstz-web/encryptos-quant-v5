'use strict';

const VERSION='3.0.0';
const COHORT='paper-v14-usdm-v1';
const {REFERENCE_COMMIT}=require('./legacy-v14-runtime.js');
const {readClosedPaperHistory}=require('../js/core/paper-account-ledger.js');
const {validateLegacyPaper}=require('./paper-legacy-live');
const SETUPS=new Set(['E1','E2','E3']);
const TFS=new Set(['1m','5m','15m']);
const SOURCES=new Set(['DIRECT_USD_M_WEBSOCKET','RECOVERED_USD_M_CLOSED_WINDOW']);
const vec=v=>Array.isArray(v)&&v.length===16&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1);
const MEGA_MFE_PCT=16;
const both=(rows,k,n)=>[0,1].every(label=>rows.filter(r=>r[k]===label).length>=n);
const lower=s=>String(s||'').toLowerCase();

function buildRows(positions,cutoverMs,{asOfMs=Infinity,agents=false}={}){
  const seen=new Set(), rows=[];
  for(const rec of readClosedPaperHistory(positions,'PAPER_CLOUD')){
    const position=positions[rec.id], snap=position.snapshot;
    const f=snap?.mlEntryV3, r=snap?.legacyPaperReceipt;
    const closeMs=rec.closedAt, openedMs=rec.openedSec*1000;
    if(rec.ledgerLegacy||f?.schema!=='PAPER_V14_USDM_VEC16_V1'||!vec(f.vec16)||
       r?.kind!=='PAPER_LEGACY_V14_INTRABAR'||r.referenceCommit!==REFERENCE_COMMIT||!SOURCES.has(r.source)||
       r.closed!==false||r.decidedMs!==f.asOfMs||r.eventId!==f.eventId||typeof r.eventId!=='string'||!r.eventId.trim()||
       f.symbol!==rec.symbol||r.symbol!==rec.symbol||r.side!=='LONG'||rec.side!=='LONG'||
       !TFS.has(f.tf)||f.tf!==r.tf||f.tf!==rec.tf||!SETUPS.has(f.setup)||f.setup!==r.setup||f.setup!==rec.strategyKey||
       !Number.isSafeInteger(f.asOfMs)||f.asOfMs<cutoverMs||!Number.isSafeInteger(openedMs)||
       openedMs+999<f.asOfMs||openedMs-f.asOfMs>60000||
       !Number.isSafeInteger(closeMs)||closeMs>asOfMs||closeMs<Math.max(openedMs,f.asOfMs)||
       !Number.isFinite(rec.netUsd)||!Number.isFinite(rec.mfePct)||rec.mfePct<0||
       !Number.isFinite(rec.maePct)||rec.maePct<0||
       (!agents&&(rec.mlOutcome==='BE_SCRATCH'||Math.abs(rec.netUsd)<0.01))||
       /manual|reset|zerar|migrac/.test(lower(rec.reason))||seen.has(f.eventId))continue;
    if(agents){
      // This replay includes scratches. They are not losses or successful entries.
      const proof=validateLegacyPaper(r,{symbol:rec.symbol,side:rec.side,tf:f.tf,setup:f.setup,
        entry:rec.entry,stop:rec.initialStop??snap.initialStop,nowMs:f.asOfMs});
      if(!proof.ok)continue;
      const saved=snap?.paperEntryContext;
      const c=f.setup==='E3' && saved?.mode==='OBSERVATION_ONLY' && saved.eventId===r.eventId && saved.tf===f.tf &&
        saved.setup===f.setup && saved.version===1 && saved.asOfMs===f.asOfMs && saved.symbol===f.symbol
        ? saved:f.context;
      let context=c?.version===1 && c.asOfMs===f.asOfMs && c.symbol===f.symbol ? c:null;
      const liquid=f.contextV1?.liquidationWave;
      if(liquid?.version===1&&liquid.mode==='CONTEXT_ONLY'&&liquid.symbol===f.symbol&&liquid.asOfMs===f.asOfMs)
        context={...(context||{}),liquidationWave:liquid};
      // Before structural trailing, the same v2 engine closed immediately at
      // the target. Keep its confirmed stops alongside its explicit targets.
      // A complete partial exit can take precedence over a target on one tick.
      const fixedStop=snap.surfPresetVersion===2 && snap.paperStructuralSurfVersion==null &&
        Number.isFinite(snap.target) && snap.target>rec.entry &&
        (rec.reason==='STOP LOSS'||rec.reason==='STOP 0x0 / ESCADA');
      const surf=rec.reason==='ALVO SURF MÁXIMO'||rec.targetTouched===true ? 1 :
        (rec.targetTouched===false && ([1,2].includes(snap.paperStructuralSurfVersion)||fixedStop) ? 0:null);
      const net=Math.abs(rec.netUsd)<.005?0:rec.netUsd;
      rows.push({id:rec.id,event:proof.key,entryMs:f.asOfMs,closeMs,setup:f.setup,tf:f.tf,
        vec16:f.vec16,context,net,profit:Number(net>0),surf,
        liq1:Number.isInteger(rec.partialStage)&&rec.partialStage>=0?Number(rec.partialStage>=1):null});
      continue;
    }
    seen.add(f.eventId);
    rows.push({id:rec.id,symbol:rec.symbol,tf:f.tf,strategyKey:f.setup,candle_time:Math.floor(f.asOfMs/1000),
      entryMs:f.asOfMs,closeMs,vec16:f.vec16,entry_price:rec.entry,
      feesUsd:position.closeRecord?.history?.feesUsd??null,
      contextV1:f.contextV1?.schema==='PAPER_CONTEXT_V1'&&f.contextV1.asOfMs===f.asOfMs?f.contextV1:null,
      entryReachedLiq1:rec.partialStage>=1,retainedPct:rec.mfePct>0?rec.netPct/rec.mfePct*100:null,
      mfe_pct:rec.mfePct,mae_pct:rec.maePct,net_pct:rec.netPct,netUsd:rec.netUsd,
      y_win:Number(rec.netUsd>0),y_mega:Number(rec.mfePct>=MEGA_MFE_PCT),
      label:rec.netUsd>0?(rec.mfePct>=MEGA_MFE_PCT?'MEGA_40_50':'WIN'):'TRAP_LOSS'});
  }
  rows.sort((a,b)=>a.entryMs-b.entryMs||a.id.localeCompare(b.id));
  if(!agents)return rows;
  // Exclude all ambiguous events rather than picking the most profitable copy.
  const counts=new Map();
  for(const row of rows)counts.set(row.event,(counts.get(row.event)||0)+1);
  return rows.filter(row=>counts.get(row.event)===1);
}

// Strict temporal holdout; even a position opened before the split cannot
// train if its outcome wasn't yet known when the test period began.
function modelFor(rows,key,fit,limits={train:10,test:5}){
  const idx=Math.floor(rows.length*.7);
  const test=rows.slice(idx);
  const boundary=test[0]?.entryMs??0;
  const train=rows.slice(0,idx).filter(r=>r.closeMs<boundary);
  const stats={train:train.length,test:test.length,testPos:test.filter(r=>r[key]===1).length};
  if(!both(train,key,limits.train)||!both(test,key,limits.test))return {...stats,status:'COLLECTING'};
  return {...stats,status:'SHADOW_EVALUATED',metrics:fit(train,test,key)};
}

// Curated mega wins and forensic bank entries remain references, not labels
// for the new engine. Do not touch the vaults or re-import old compact/SQL.
function references(curation,forensic,neural){
  const deleted=curation?.deletedIds||{};
  const values=x=>Object.entries(x||{}).filter(([,v])=>v&&typeof v==='object');
  const curated=values(curation?.approvedById).filter(([k,v])=>!deleted[k]&&!deleted[v.id]&&
    v.status==='GOLD'&&Number(v.y_mega)===1);
  const megaPattern=(source)=>values(source).filter(([k,v])=>!deleted[k]&&!deleted[v.id]&&
    (['MEGA_ROOT','MEGA_WIN','MEGA_40_50'].includes(v.kind)||['MEGA_ROOT','MEGA_WIN','MEGA_40_50'].includes(v.label||v.lbl||v.type)||Number(v.y_mega)===1));
  return {savedMegaWins:curated.length,forensicMegaRows:megaPattern(forensic?.samples||forensic).length,neuralMegaRows:megaPattern(neural).length};
}
module.exports={VERSION,COHORT,buildRows,modelFor,references};

// Expanding folds. Evaluate the frozen Vec16 only, never impute missing
// pre-cutover macro features or feed realized outcomes to the model.
function walkForward(rows,fit){
  const folds=[],predictions=[];
  const width=Math.max(1,Math.ceil(rows.length/6));
  for(let i=Math.ceil(rows.length/2);i<rows.length;i+=width){
    const test=rows.slice(i,i+width),start=test[0].entryMs;
    const train=rows.slice(0,i).filter(r=>r.closeMs<start);
    if(!both(train,'y_win',1)||train.length<10)continue;
    const model=fit(train,[],'y_win');
    folds.push({start,train:train.length,test:test.length});
    for(const row of test){
      const score=model.weights.reduce((z,w,k)=>z+w*row.vec16[k],model.bias);
      predictions.push({...row,p:1/(1+Math.exp(-score))});
    }
  }
  function stats(list){
    let net=0,peak=0,drawdown=0;
    for(const x of [...list].sort((a,b)=>a.closeMs-b.closeMs)){
      net+=x.netUsd;peak=Math.max(net,peak);drawdown=Math.max(drawdown,peak-net);
    }
    return {n:list.length,losses:list.filter(x=>x.netUsd<0).length,net,drawdown,
      fees:list.every(x=>Number.isFinite(x.feesUsd))?list.reduce((s,x)=>s+x.feesUsd,0):null};
  }
  return {mode:'SHADOW_ONLY',folds,all:stats(predictions),selected:stats(predictions.filter(x=>x.p>=.58)),
    accuracy:predictions.length?predictions.filter(x=>Number(x.p>=.52)===x.y_win).length/predictions.length:null};
}
module.exports.walkForward=walkForward;

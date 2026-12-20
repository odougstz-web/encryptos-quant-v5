'use strict';

const VERSION='3.0.0';
const COHORT='paper-v14-usdm-v1';
const {REFERENCE_COMMIT}=require('./legacy-v14-runtime.js');
const {readClosedPaperHistory}=require('../js/core/paper-account-ledger.js');
const SETUPS=new Set(['E1','E2','E3']);
const TFS=new Set(['1m','5m','15m']);
const SOURCES=new Set(['DIRECT_USD_M_WEBSOCKET','RECOVERED_USD_M_CLOSED_WINDOW']);
const vec=v=>Array.isArray(v)&&v.length===16&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1);
const MEGA_MFE_PCT=16;
const both=(rows,k,n)=>[0,1].every(label=>rows.filter(r=>r[k]===label).length>=n);
const lower=s=>String(s||'').toLowerCase();

function buildRows(positions,cutoverMs){
  const seen=new Set(), rows=[];
  for(const rec of readClosedPaperHistory(positions,'PAPER_CLOUD')){
    const position=positions[rec.id], snap=position.snapshot;
    const f=snap?.mlEntryV3, r=snap?.legacyPaperReceipt;
    const closeMs=rec.closedAt, openedMs=rec.openedSec*1000;
    if(rec.ledgerLegacy||f?.schema!=='PAPER_V14_USDM_VEC16_V1'||!vec(f.vec16)||
       r?.kind!=='PAPER_LEGACY_V14_INTRABAR'||r.referenceCommit!==REFERENCE_COMMIT||!SOURCES.has(r.source)||
       r.closed!==false||r.decidedMs!==f.asOfMs||r.eventId!==f.eventId||typeof r.eventId!=='string'||
       f.symbol!==rec.symbol||r.symbol!==rec.symbol||r.side!=='LONG'||rec.side!=='LONG'||
       !TFS.has(f.tf)||f.tf!==r.tf||f.tf!==rec.tf||!SETUPS.has(f.setup)||f.setup!==r.setup||f.setup!==rec.strategyKey||
       !Number.isSafeInteger(f.asOfMs)||f.asOfMs<cutoverMs||!Number.isSafeInteger(openedMs)||
       openedMs+999<f.asOfMs||openedMs-f.asOfMs>60000||
       !Number.isSafeInteger(closeMs)||closeMs<Math.max(openedMs,f.asOfMs)||
       !Number.isFinite(rec.netUsd)||!Number.isFinite(rec.mfePct)||rec.mfePct<0||
       !Number.isFinite(rec.maePct)||rec.maePct<0||
       rec.mlOutcome==='BE_SCRATCH'||Math.abs(rec.netUsd)<0.01||
       /manual|reset|zerar|migrac/.test(lower(rec.reason))||seen.has(f.eventId))continue;
    seen.add(f.eventId);
    rows.push({id:rec.id,symbol:rec.symbol,tf:f.tf,strategyKey:f.setup,candle_time:Math.floor(f.asOfMs/1000),
      entryMs:f.asOfMs,closeMs,vec16:f.vec16,entry_price:rec.entry,
      mfe_pct:rec.mfePct,mae_pct:rec.maePct,net_pct:rec.netPct,netUsd:rec.netUsd,
      y_win:Number(rec.netUsd>0),y_mega:Number(rec.mfePct>=MEGA_MFE_PCT),
      label:rec.netUsd>0?(rec.mfePct>=MEGA_MFE_PCT?'MEGA_40_50':'WIN'):'TRAP_LOSS'});
  }
  return rows.sort((a,b)=>a.entryMs-b.entryMs||a.id.localeCompare(b.id));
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

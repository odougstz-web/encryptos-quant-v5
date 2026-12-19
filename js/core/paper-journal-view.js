(function (root, factory) {
  if (typeof module==='object' && module.exports) module.exports=factory();
  else root.EncryptosPaperJournalView=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function number(value){
    if (value==null || (typeof value==='string' && value.trim()==='')) return null;
    const n=Number(value);return Number.isFinite(n)?n:null;
  }
  function sec(value){
    const n=number(value);
    return n>0?Math.floor(n>100000000000?n/1000:n):0;
  }
  function rows(state){
    const result=[];
    for(const [key,p] of Object.entries(state?.positions||{})){
      const rec=p?.closeRecord;
      if(!p?.symbol||p.status!=='CLOSED'||!rec)continue;
      const h=rec.history||rec, snap=p.snapshot||{}, final=rec.snapshot||{};
      const roe=number(rec.roePct??h.roePct);
      const netUsd=number(rec.netUsd??h.netUsd);
      const closedSec=sec(p.closedAt??h.closedSec??h.closedAt);
      const timeSec=sec(final.openedSec??snap.openedSec??h.openedAt??p.openedAt);
      const side=p.side==='LONG'||p.side==='SHORT'?p.side:null;
      if(!closedSec||!timeSec||!side)continue;
      const mfe=number(h.mfePct??final.mfePct??h.maxFavorablePct);
      const mae=number(h.maePct??final.maePct??h.maxAdversePct);
      const vec=h.entryVec16??h.vec16??snap.entryVec16;
      const native=Array.isArray(vec)&&vec.length===16&&vec.every(x=>typeof x==='number'&&Number.isFinite(x));
      result.push({
        id:String(p.id||key),symbol:p.symbol,source:'PAPER_LEDGER',sourceLabel:'Ledger Paper · '+String(p.source||'PAPER'),
        originNode:'PAPER_LEDGER', rawRefId:String(p.id||key), tf:String(final.tf??snap.tf??h.tf??'—'),side,timeSec,closedSec,
        entryPrice:number(p.entry??h.entry),setupTag:String(h.setupTag??snap.setupTag??snap.strategyName??'Paper'),
        mfePct:mfe??0,maePct:mae??0,roePct:roe??0,netPct:number(rec.netPct??h.netPct),netUsd,
        outcomeCat:netUsd===null?'UNCLASSIFIED':netUsd<-.005?'TRAP':mfe>=15?'MEGA':netUsd>.005?'WIN':'SCRATCH',
        hasNativeVec16:native,vec16:native?vec:null,closeReason:String(rec.reason??h.reason??''),
        telegramStatus:p.telegramDelivery?.status??h.telegramEntryStatus??null,telegramMessageId:p.telegramDelivery?.messageId??h.telegramMessageId??null
      });
    }
    return result.sort((a,b)=>b.closedSec-a.closedSec || a.id.localeCompare(b.id));
  }
  return {rows};
});

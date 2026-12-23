/* Versioned PAPER study settings. Deliberately separate from operational risk and entry authority. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.EncryptosStrategyLab=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const DEFAULT=Object.freeze({mode:'ORIGINAL',runnerPct:25,min1h:2,min4h:2,reclaimCloses:2,entryObserve:true,reentryObserve:true});
  function num(v,d,lo,hi){return typeof v==='number'&&Number.isFinite(v)?Math.max(lo,Math.min(hi,Math.round(v))):d;}
  function settings(s={}){
    s=s&&typeof s==='object'?s:{};
    return {mode:s.mode==='SHADOW'?'SHADOW':'ORIGINAL',runnerPct:num(s.runnerPct,25,0,50),
      min1h:num(s.min1h,2,1,4),min4h:num(s.min4h,2,1,4),reclaimCloses:num(s.reclaimCloses,2,1,3),
      entryObserve:s.entryObserve!==false,reentryObserve:s.reentryObserve!==false};
  }
  function text(s,n){return typeof s==='string'?s.trim().slice(0,n):'';}
  function item(r){return {revision:text(r?.revision,80)||'original',updatedAt:Number.isSafeInteger(r?.updatedAt)&&r.updatedAt>0?r.updatedAt:0,
    note:text(r?.note,240),settings:settings(r?.settings)};}
  function normalize(raw){
    // Unknown schema fails closed; never treat unknown fields as active study settings.
    if(!raw||raw.schema!==1)return {schema:1,...item({}),history:[]};
    const h=Array.isArray(raw.history)?raw.history:[];
    return {schema:1,...item(raw),history:h.filter(x=>x&&typeof x==='object').slice(0,6).map(item)};
  }
  function digest(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(16);}
  function revise(current,draft,note,at){
    const prev=normalize(current),next=settings(draft);
    if(!Number.isSafeInteger(at)||at<=prev.updatedAt)throw new Error('Horário de revisão inválido');
    if(JSON.stringify(prev.settings)===JSON.stringify(next))return {changed:false,config:prev};
    const explanation=text(note,240);
    return {changed:true,config:{schema:1,revision:'lab-'+at+'-'+digest(JSON.stringify(next)+explanation),updatedAt:at,note:explanation,
      settings:next,history:[item(prev),...prev.history].slice(0,6)}};
  }
  return {DEFAULT,settings,normalize,revise};
});

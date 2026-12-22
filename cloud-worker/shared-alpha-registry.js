'use strict';
// The same persisted registry the Super Painel consumes. A saved record is
// classification evidence, not a signal or freshly verified exchange listing.
const asKeys=value=>Array.isArray(value)?value:value&&typeof value==='object'?Object.keys(value).filter(k=>value[k]):[];
const validKey=(v,base)=>typeof v==='string'&&(base?/^[A-Z0-9]{1,32}$/:/^[A-Z0-9]{1,32}USDT$/).test(v);
function parsePanelRegistry(pkg,now){
  if(!pkg||typeof pkg!=='object'||!Number.isSafeInteger(pkg.updatedAt)||pkg.updatedAt<=0||pkg.updatedAt>now)return null;
  const read=(key,base)=>{
    const list=asKeys(pkg[key]);
    if(list.length>5000)return null;
    return new Set(list.map(x=>typeof x==='string'?x.toUpperCase():x).filter(x=>validKey(x,base)));
  };
  const officialBases=read('officialBases',true),perpOnlySyms=read('perpOnlySyms',false),alphaSubTypeSyms=read('alphaSubTypeSyms',false);
  if(!officialBases||!perpOnlySyms||!alphaSubTypeSyms||(!officialBases.size&&!perpOnlySyms.size&&!alphaSubTypeSyms.size))return null;
  const onboardMap=new Map(Object.entries(pkg.onboardMap||{}).filter(([s,t])=>validKey(s,false)&&Number.isSafeInteger(t)&&t>0&&t<=now));
  return {officialBases,perpOnlySyms,alphaSubTypeSyms,onboardMap,registryUpdatedAt:pkg.updatedAt,
    registryOrigin:typeof pkg.source==='string'?pkg.source.slice(0,80):null};
}
function applyPanelRegistry(reg,pkg,now){
  const parsed=parsePanelRegistry(pkg,now);
  if(!parsed||reg.source==='PANEL_FIREBASE'&&parsed.registryUpdatedAt<reg.registryUpdatedAt)return false;
  Object.assign(reg,parsed,{source:'PANEL_FIREBASE',loaded:true,ts:now,lastSharedReadAt:now,lastSharedStatus:'OK'});
  return true;
}
function describeAlphaRegistry(reg,now){
  return {source:reg.source,loaded:reg.loaded,registryUpdatedAt:reg.registryUpdatedAt??null,
    registryAgeMs:reg.registryUpdatedAt?Math.max(0,now-reg.registryUpdatedAt):null,
    observedAt:reg.lastSharedReadAt??null,lastSharedStatus:reg.lastSharedStatus??null,registryOrigin:reg.registryOrigin??null,
    officialBases:reg.officialBases.size,perpOnlySymbols:reg.perpOnlySyms.size,alphaSubtypes:reg.alphaSubTypeSyms.size};
}
module.exports={parsePanelRegistry,applyPanelRegistry,describeAlphaRegistry};

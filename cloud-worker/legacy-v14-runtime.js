'use strict';
// Historical code is immutable. This adapter only supplies market data and
// operational state; it never calculates or overrides a strategy verdict.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const manifest=require('./legacy-v14/manifest.json');
const scripts=Object.entries(manifest.files).map(([file,sha])=>{
  const bytes=fs.readFileSync(path.join(__dirname,'legacy-v14',file));
  const actual=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(actual!==sha) throw Error('Historical source mismatch: '+file);
  return new vm.Script(bytes.toString('utf8'),{filename:'legacy-v14/'+file});
});
function createRuntime({clock=()=>Date.now(),c3=[],registry=null,regime=null,ltbEvidenceFilter=null}={}){
  const store=new Map([['eq5_curadoria_c3_list_v1',JSON.stringify(Object.fromEntries([...c3].map(s=>[s,{}])))]]);
  let tapes={}, activeRegime=regime, paperFeature=null;
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[clock()]));}
    static now(){return clock();}
  }
  const ctx=vm.createContext({
    Date:Clock, console, localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
    fetch:async url=>{
      const u=new URL(url);
      if(!['fapi.binance.com','data-api.binance.vision'].includes(u.hostname)||!['/fapi/v1/klines','/api/v3/klines'].includes(u.pathname)) return {ok:false};
      const key=u.searchParams.get('symbol')+':'+u.searchParams.get('interval');
      const source=u.hostname==='fapi.binance.com'?'BINANCE_USDM':'BINANCE_SPOT';
      const rows=(tapes[key]||[]).filter(b=>b.marketSource===source);
      return {ok:true,json:async()=>rows.slice(-Number(u.searchParams.get('limit'))).map(b=>[
        b.marketOpenTimeMs??b.time*1000,b.open,b.high,b.low,b.close,b.rawVolCoin||0,b.marketCloseTimeMs,
        b.quoteVolume??b.volume,b.trades,0,b.takerBuyVol
      ])};
    }
  });
  for(const script of scripts) script.runInContext(ctx,{timeout:1500});
  const panel=ctx.EncryptosSuperEnsemble, btc=ctx.EncryptosBtcRegimeBots;
  // The historical script remains byte-identical; its same scoring and engine
  // selection run on corrected evidence. This optional adapter is scoped to
  // the panel's explicit strict trendline calls, never the optimizer.
  if(typeof ltbEvidenceFilter==='function'){
    const trend=ctx.EncryptosTrendlinesLtb, compute=trend.computeAutoTrendlines;
    trend.computeAutoTrendlines=function(rows,tf,options){
      const pack=compute.apply(this,arguments);
      return options?.strictBacktest===true?ltbEvidenceFilter(pack,tf):pack;
    };
  }

  if(registry) Object.assign(panel.getState().alphaRegistry,JSON.parse(JSON.stringify(registry)));
  const engine=ctx.EncryptosBacktestEngine;
  const optimize=engine.runFullOptimization;
  engine.runFullOptimization=function(input){
    const out=optimize.apply(this,arguments);
    const last=out?.features?.at(-1);
    if(input?.mode==='IGNITION_LONG' && Number.isSafeInteger(last?.time) &&
      Array.isArray(last.vec16)&&last.vec16.length===16&&last.vec16.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)){
      paperFeature={symbol:input.symbol,tf:input.tf,timeSec:last.time,vec16:Array.from(last.vec16)};
    }
    return out;
  };
  const original=btc.getSnapshot;
  btc.getSnapshot=()=>({...original(),regime:activeRegime?JSON.parse(JSON.stringify(activeRegime)):null});
  function setMarket({c3=[],registry=null,regime=null,liquidity=null}={}){
    store.set('eq5_curadoria_c3_list_v1',JSON.stringify(Object.fromEntries([...c3].map(s=>[s,{}]))));
    if(registry) Object.assign(panel.getState().alphaRegistry,JSON.parse(JSON.stringify(registry)));
    activeRegime=regime;
    panel.getState().liq24x7=liquidity;
  }
  return {panel,btc,engine:ctx.EncryptosBacktestEngine,setMarket,
    async audit(candidate,tf,input,liq24x7,capture=false){
      tapes=input; paperFeature=null;
      panel.getState().liq24x7=liq24x7||null;
      const result=JSON.parse(JSON.stringify(await panel.auditCoinAcross3Engines(candidate,tf)));
      if(capture&&paperFeature?.symbol===candidate.symbol&&paperFeature.tf===tf)result.mlFeature=paperFeature;
      return result;
    }};
}
module.exports={createRuntime,REFERENCE_COMMIT:manifest.commit};

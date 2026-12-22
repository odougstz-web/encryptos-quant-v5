'use strict';
// Offline, conditional on a confirmed entry. No writes, no network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {MS,readWave,shadowPlan}=require('../cloud-worker/paper-fractal');
const {cohorts}=require('../cloud-worker/usdm-cohorts');
const execution=require('../js/strategy/paper-execution');
const current=require('../js/strategy/unified-paper-engine');
const M=60000,cutoff=Date.parse('2026-12-22T15:08:00Z');
const local=t=>new Date(t).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const stamp=t=>t<1e11?t*1000:t;
const round=x=>x==null?null:+x.toFixed(6);
function baseline(dir){
  const env=vm.createContext({});
  for(const f of ['paper-execution','unified-paper-engine'])
    vm.runInContext(fs.readFileSync(path.join(dir,'js/strategy',f+'.js'),'utf8'),env);
  return {engine:env.EncryptosUnifiedPaperEngine,trail:require(path.resolve(dir,'cloud-worker/paper-structural-surf')).proposeTrail};
}
function market(dir,symbol){
  const load=k=>read(path.join(dir,symbol+k));
  const minute=load(''),quarter=load('.15m');
  const input={symbol,source:'BINANCE_USDM',bars:quarter,oi:load('.oi'),lsr:load('.lsr'),fund:load('.fund')};
  const data={'1m':minute,'15m':quarter,'1h':load('.1h'),'4h':load('.4h'),'1d':load('.1d'),
    btc:read(path.join(dir,'BTCUSDT.1h'))};
  data['5m']=[];
  for(let i=0;i+4<minute.length;i++){
    const r=minute[i],a=minute.slice(i,i+5);
    if(r[0]%MS['5m']||a.some((x,j)=>x[0]!==r[0]+j*M))continue;
    data['5m'].push([r[0],r[1],Math.max(...a.map(x=>+x[2])),Math.min(...a.map(x=>+x[3])),
      a[4][4],null,a[4][6],a.reduce((s,x)=>s+Number(x[7]),0)]);
  }
  const stream={closedWindow(sym,tf,n,at){
    return data[sym==='BTCUSDT'?'btc':tf].filter(r=>r[6]<at).slice(-n).map(r=>({
      time:r[0]/1000,marketSymbol:sym,marketSource:'BINANCE_USDM',marketTf:tf,
      marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:r[0],marketCloseTimeMs:r[6],
      marketObservedAtMs:r[6]+1,open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[7]}));
  }};
  return {minute,stream,input};
}
function simulate(v,feed,base,roe){
  const {symbol,entry,qty,leverage,snapshot:s}=v,opened=stamp(v.openedAt);
  const engine=base?base.engine:current,events=[];
  const first=Math.floor(opened/M)*M;
  const bar=feed.minute.find(r=>r[0]===first);
  if(!bar||entry<+bar[3]||entry>+bar[2]||!s.initialStop||!s.legacyPaperReceipt||
    v.side!=='LONG'||!(qty>0&&s.liq1>entry&&s.liq2>s.liq1))return {status:'UNVERIFIED'};
  let w={source:'PAPER_CLOUD',side:'LONG',symbol,entry,leverage,initialStop:s.initialStop,stop:s.initialStop,
    qtyInitial:qty,qtyOpen:qty,partialTakePct:s.partialTakePct,liq1:s.liq1,liq2:s.liq2,target:s.target,
    openedSec:opened/1000,legacyPaperReceipt:s.legacyPaperReceipt,surfPresetVersion:2,paperStructuralSurfVersion:2,
    paperSurfTrailVersion:2,beTriggerRoePct:roe};
  let last=first,exit=null,reason=null,px=entry,wave,pools;
  for(const r of feed.minute){
    const t=r[0],end=t+M;
    if(t<=first||end>cutoff)continue;
    if(t!==last+M||r[6]!==end-1)return {status:'GAP',at:local(t)};
    last=t;
    const low=+r[3],high=+r[2],close=+r[4],before=w.stop;
    function tick(price){
      px=price;
      const out=engine.transition(w,price,null,{});
      if(!out.ok)throw Error(out.reason);
      w=out.position;
      for(const event of out.events){
        if(event.qty)w.partials.at(-1).at=end;
        events.push([local(end),event.type,price,w.stop,event.qty??null]);
      }
      if(out.close){exit=price;reason=out.close;}
    }
    if(low<=before){tick(Math.min(before,+r[1]));break;}
    w.maePct=Math.max(w.maePct||0,(entry-low)/entry*100);
    const levels=[roe?entry*(1+roe/leverage/100):0,w.liq1,w.liq2,w.target];
    for(const price of [...new Set(levels)].filter(x=>x>=low&&x<=high).sort((a,b)=>a-b)){
      if(price>w.stop)tick(price);
      if(reason)break;
    }
    if(reason)break;
    w.mfePct=Math.max(w.mfePct||0,(high-entry)/entry*100);
    tick(close);
    if(reason)break;
    if(!w.partials.length)continue;
    if(base){
      const trail=base.trail(w,feed.stream.closedWindow(symbol,'15m',48,end),null,close,end);
      if(trail){w.stop=trail.stop;w.structuralSurf=trail;events.push([local(end),'TRAIL_15m',w.stop]);}
    }else{
      wave=readWave(feed.stream,symbol,end,wave);
      if(!pools||end%MS['15m']===0)pools=cohorts({...feed.input,now:end});
      const plan=shadowPlan(w,wave,pools,close);
      if(plan.stop>w.stop){w.stop=plan.stop;events.push([local(end),'TRAIL_'+plan.tf,w.stop]);}
      // A quote must cross this revised reference on a subsequent bar.
      if(w.partialStage===1&&plan.nextZone>w.liq1&&plan.nextZone<w.liq2){
        w.liq2=plan.nextZone;events.push([local(end),'REF2',w.liq2]);
      }
    }
  }
  if(last===first)return {status:'NO_FOLLOWUP'};
  return {status:reason||'OPEN_MARK',through:local(last+M),exit,mark:exit?null:px,stop:w.stop,
    mfe:round(w.mfePct),mae:round(w.maePct),net:round(w.realizedUsd+execution.leg('LONG',entry,px,w.qtyOpen).netUsd),events};
}
function report(positions,dir,original,roe){
  const base=baseline(original),results=[];
  for(const symbol of ['SKYAI','USELESS','RIVER','POWER','BMT','INIT','FIGHT'].map(x=>x+'USDT')){
    const feed=market(dir,symbol);
    const trades=Object.values(positions).filter(v=>v.symbol===symbol&&v.status==='CLOSED'&&stamp(v.closedAt)<=cutoff)
      .sort((a,b)=>stamp(b.openedAt)-stamp(a.openedAt));
    for(const v of symbol==='SKYAIUSDT'?trades.filter(v=>stamp(v.openedAt)>=Date.parse('2026-12-22T00:00Z')).reverse():trades.slice(0,1)){
      const s=v.snapshot;
      results.push({symbol,id:v.id,opened:local(stamp(v.openedAt)),entry:v.entry,stop:s.initialStop,leverage:v.leverage,
        risk:round(-execution.leg('LONG',v.entry,s.initialStop,v.qty).netUsd),
        A:{exit:v.closeRecord.exit,through:local(stamp(v.closedAt)),mfe:s.mfePct,mae:s.maePct,net:v.closeRecord.netUsd,
          status:v.closeRecord.reason,partials:s.partials?.map(x=>[local(x.at),x.type,x.qty,x.netUsd])},
        B:simulate(v,feed,base,s.beTriggerRoePct),C:simulate(v,feed,null,roe)});
    }
  }
  return results;
}
if(require.main===module){
  const [file,dir,base,roe='35']=process.argv.slice(2);
  console.log(JSON.stringify(report(read(file),dir,base,+roe),null,2));
}
module.exports={simulate,market,report};

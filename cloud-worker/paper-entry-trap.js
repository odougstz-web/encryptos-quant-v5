'use strict';
// PAPER only: veto only a previously observed structural failure which is
// still unrecovered. A wick, a red EMA, the absence of an optional signal,
// an arbitrary distance or low taker ratio is not a trap.
const {confirmed}=require('./paper-agent-context');
const M=60000;
const FLOOR='PAPER_AGUARDA_RECLAIM_FUNDO_5M';
const FAILED='PAPER_AGUARDA_RECLAIM_ROMPIMENTO_FALSO_5M';
const MICRO='PAPER_AGUARDA_RECLAIM_QUEDA_1M';
const PENDING='PAPER_AGUARDA_FECHAMENTO_1M_RECLAIM_5M';
const TTL_MS=5*M, MAX_LATCHES=128;
const median15=values=>[...values].sort((a,b)=>a-b)[7];
const tr=(b,p)=>Math.max(b.high-b.low,Math.abs(b.high-p.close),Math.abs(b.low-p.close));
// A micro failure is scoped to the symbol, not the setup label. The
// original entry authority still decides whether a fresh setup qualifies.
function createEntryTrap(){
 const latches=new Map();
 return function inspectEntryTrap({symbol,now,price,stream,entryRows,entryTf}={}){
  const clear=(status='CLEAR')=>({status,defer:false});
  if(!Number.isSafeInteger(now))return clear('UNAVAILABLE');
  const key=typeof symbol==='string'&&symbol?symbol:null;
  const seen=key?latches.get(key):null;
  const expired=seen&&seen.expiresAt<=now?{...clear('EXPIRED_NOT_RECLAIMED'),...seen,kind:'MICRO_FALL'}:null;
  for(const [k,v] of latches)if(v.expiresAt<=now)latches.delete(k);
  let micro=key?latches.get(key):null,microRecovered=null;
  const pending=(close1)=>({status:'WAIT_RECLAIM',defer:true,kind:'MICRO_FALL',reason:MICRO,...micro,last1Close:close1?.close??null,price:Number.isFinite(price)?price:null});
  if(!Number.isFinite(price)||price<=0)return micro?pending(null):expired||clear('UNAVAILABLE');
  const one=confirmed(stream?.closedWindow?.(symbol,'1m',16,now)||[],symbol,'1m',now).slice(-16);
  const close1=one.at(-1);
  if(micro){
    const reclaimed=close1&&close1.marketCloseTimeMs+1>micro.failedAt&&close1.close>=micro.level&&price>=micro.level;
    const base=one.at(-2),retest=close1;
    const defended=base&&retest&&base.marketOpenTimeMs>=micro.failedAt&&retest.low>base.low&&retest.close>base.high&&price>=base.high;
    if(reclaimed||defended){
      microRecovered={...clear(reclaimed?'RECLAIMED':'NEW_DEFENDED_BASE'),...micro,kind:'MICRO_FALL'};
      latches.delete(key);micro=null;
    }
  }else if(key&&one.length===16){
    const last3=one.slice(-3);
    const median=median15(one.slice(1).map((b,i)=>tr(b,one[i])));
    const level=Math.min(...last3.map(b=>b.low)),drop=last3[0].open-price;
    if(price<level&&median>0&&drop>=3*median){
      micro={level,failedAt:now,expiresAt:now+TTL_MS,drop,medianTrueRange:median};
      if(latches.size>=MAX_LATCHES)latches.delete(latches.keys().next().value);
      latches.set(key,micro);
    }
  }
  const pendingMicro=micro?pending(close1):null;
  const five=confirmed(entryTf==='5m'&&Array.isArray(entryRows)?entryRows:
    stream?.closedWindow?.(symbol,'5m',8,now)||[],symbol,'5m',now);
  if(five.length<5)return pendingMicro||microRecovered||expired||clear('UNAVAILABLE');
  const last=five.at(-1);
  const decision=(kind,level,failedAt)=>{
    // A later one-minute close back through the same level plus current
    // price acceptance can release immediately: no additional 5m wait.
    if(price>=level){
      if(!close1)return {status:'RECLAIM_UNVERIFIED',defer:true,reason:PENDING,kind,level,failedAt,price};
      if(close1.marketCloseTimeMs+1>=failedAt&&close1.close>=level)
        return pendingMicro||{...clear('RECLAIMED'),kind,level,failedAt};
    }
    return {status:'WAIT_RECLAIM',defer:true,kind,reason:kind==='FLOOR_LOST'?FLOOR:FAILED,
      level,failedAt,last5Close:last.close,last1Close:close1?.close??null,price};
  };
  // Four prior completed 5m bars define a local support; only an actual
  // *closed* loss of that support counts. An intra-candle sweep can recover.
  // Keep the pre-failure level frozen for the next three completed 5m bars;
  // rolling a new low into the floor is not evidence of recovery. A real
  // higher-low base formed AFTER the break also allows a fresh setup.
  for(let i=five.length-1;i>=Math.max(4,five.length-3);i--){
    const b=five[i],floor=Math.min(...five.slice(i-4,i).map(x=>x.low)),after=five.slice(i+1);
    if(b.close>=floor||after.some(x=>x.close>=floor))continue;
    const base=after.at(-2),retest=after.at(-1);
    if(base&&retest&&retest.low>base.low&&retest.close>base.high&&price>=base.high)continue;
    return decision('FLOOR_LOST',floor,b.marketCloseTimeMs+1);
  }
  // A genuinely failed 5m breakout is not an ordinary retest. The completed
  // failure must close under both the broken ceiling AND the breakout low.
  for(let i=five.length-2;i>=Math.max(4,five.length-4);i--){
    const b=five[i],base=five.slice(i-4,i);
    const cap=Math.max(...base.map(x=>x.high));
    if(!(b.open<=cap&&b.close>cap))continue;
    const broken=Math.min(cap,b.low);
    if(last.close<broken)return decision('FAILED_BREAK',broken,last.marketCloseTimeMs+1);
  }
  return pendingMicro||microRecovered||expired||clear();
 };
}
const inspectEntryTrap=createEntryTrap();
module.exports={inspectEntryTrap,createEntryTrap,FLOOR,FAILED,MICRO,PENDING};

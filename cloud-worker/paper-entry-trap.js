'use strict';
// PAPER only: veto only a previously observed structural failure which is
// still unrecovered. A wick, a red EMA, the absence of an optional signal,
// an arbitrary distance or low taker ratio is not a trap.
const {confirmed}=require('./paper-agent-context');
const M=60000;
const FLOOR='PAPER_AGUARDA_RECLAIM_FUNDO_5M';
const FAILED='PAPER_AGUARDA_RECLAIM_ROMPIMENTO_FALSO_5M';
function inspectEntryTrap({symbol,now,price,stream,entryRows,entryTf}={}){
  const clear=(status='CLEAR')=>({status,defer:false});
  if(!Number.isFinite(price)||price<=0||!Number.isSafeInteger(now))return clear('UNAVAILABLE');
  const five=confirmed(entryTf==='5m'&&Array.isArray(entryRows)?entryRows:
    stream?.closedWindow?.(symbol,'5m',8,now)||[],symbol,'5m',now);
  if(five.length<5)return clear('UNAVAILABLE');
  const last=five.at(-1);
  const close1=confirmed(stream?.closedWindow?.(symbol,'1m',6,now)||[],symbol,'1m',now).at(-1);
  const decision=(kind,level,failedAt)=>{
    // A later one-minute close back through the same level plus current
    // price acceptance can release immediately: no additional 5m wait.
    if(price>=level){
      if(!close1)return {...clear('RECLAIM_UNVERIFIED'),kind,level,failedAt};
      if(close1.marketCloseTimeMs+1>=failedAt&&close1.close>=level)
        return {...clear('RECLAIMED'),kind,level,failedAt};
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
  return clear();
}
module.exports={inspectEntryTrap,FLOOR,FAILED};

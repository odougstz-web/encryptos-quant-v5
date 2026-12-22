'use strict';
const {confirmed,breakout}=require('./paper-agent-context');
const MIN=60000, ARM_MS=20*MIN, FRESH_MS=45000;
const finite=v=>Number.isFinite(v)&&v>0;
const typicalRange=bars=>{
  const tr=bars.slice(1).map((b,i)=>Math.max(b.high-b.low,Math.abs(b.high-bars[i].close),Math.abs(b.low-bars[i].close))).sort((a,b)=>a-b);
  return tr.length?tr[Math.floor(tr.length/2)]:0; // 15 true ranges for 16 bars
};
function declineEvidence(one,price){
  if(one.length<16||!finite(price))return null;
  const recent=one.slice(-16), normal=typicalRange(recent);
  if(!finite(normal))return null;
  const three=recent.slice(-3), floor=Math.min(...three.map(b=>b.low)), delta=(price-three[0].open)/normal;
  return {floor,normal,delta,belowThreeLow:price<floor,falling:price<floor&&delta<=-3};
}
function buyer(b){return b?.volume>0&&Number.isFinite(b.observedBuyQuote)&&b.observedBuyQuote>b.volume/2&&b.observedBuyQuote<=b.volume&&b.close>b.open;}
function createMicroTiming(){
  const records=new Map();
  return {
    inspect({symbol,now,price,stream,enabled=true}){
      if(!enabled)return {state:'DISABLED'};
      for(const [s,w] of records)if(now-w.at>=ARM_MS)records.delete(s);
      const one=confirmed(stream?.closedWindow?.(symbol,'1m',20,now)||[],symbol,'1m',now);
      const proof=declineEvidence(one,price);
      let w=records.get(symbol);
      if(!proof)return {state:w?'WAIT_USDM_1M':'UNAVAILABLE',defer:!!w};
      if(proof.falling){
        if(!w){
          const five=confirmed(stream?.closedWindow?.(symbol,'5m',16,now)||[],symbol,'5m',now);
          const floor=breakout(one,five).floor;
          w={at:now,low:price,microFloor:proof.floor,macroFloor:finite(floor)&&floor<proof.floor&&floor>=price-2*proof.normal?floor:null};
          records.set(symbol,w);
        }
        w.low=Math.min(w.low,price);
        return {state:'ARMED_DOWNSIDE',defer:true,...proof,armedAt:w.at};
      }
      if(!w)return {state:'CLEAR',...proof};
      const after=one.filter(b=>b.marketCloseTimeMs+1>w.at);
      const last=after.at(-1);
      if(!last)return {state:'WAIT_RECLAIM',defer:true,armedAt:w.at};
      const low=Math.min(w.low,...after.map(b=>b.low)),closedAt=last.marketCloseTimeMs+1;
      const reclaim=[w.macroFloor,w.microFloor].find(level=>finite(level)&&low<level&&last.close>level&&price>level);
      if(reclaim&&buyer(last)&&last.low>=low&&now-closedAt<FRESH_MS){
        const stop=low-proof.normal*.2;
        if(finite(stop)&&stop<low&&price>=reclaim){
          const result={state:'RECOVERED',defer:false,armedAt:w.at,confirmedMs:closedAt,
            status:'READY',watchVersion:2,symbol,newWave:true,defendedLow:low,reclaimHigh:reclaim,
            structuralStop:stop,route:'MICRO_SWEEP_RECLAIM'};
          // Only the fresh close may release; keep armed if later risk or original
          // strategy doesn't approve, and recheck from current evidence next cycle.
          return result;
        }
      }
      return {state:'WAIT_RECLAIM',defer:true,armedAt:w.at,low};
    },
    consume(symbol){records.delete(symbol);}
  };
}
module.exports={typicalRange,declineEvidence,createMicroTiming};

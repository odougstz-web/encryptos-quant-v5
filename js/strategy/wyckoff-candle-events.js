(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.EncryptosWyckoffCandleEvents=api;
})(globalThis,function(){
  'use strict';
  const valid=b=>b&&[b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
  // Same chart formula, applied to past candles only. Window is explicit:
  // 18 = chart Wyckoff; 5 = local pullback context, NOT the chart marker.
  function eventAt(c,i,lookback=18){
    if(!Array.isArray(c)||i<lookback||!valid(c[i]))return null;
    const cur=c[i],prev=c.slice(i-lookback,i);
    if(!prev.every(valid))return null;
    const high=Math.max(...prev.map(b=>b.high)),low=Math.min(...prev.map(b=>b.low));
    const body=Math.abs(cur.close-cur.open)||(cur.high-cur.low)*.1;
    const lower=Math.min(cur.open,cur.close)-cur.low, upper=cur.high-Math.max(cur.open,cur.close);
    const volumeOK=Number.isFinite(cur.volume)&&prev.every(b=>Number.isFinite(b.volume)&&b.volume>=0);
    const avg=volumeOK?prev.reduce((a,b)=>a+b.volume,0)/lookback:null;
    let type=null;
    if(cur.low<low&&cur.close>low&&lower>body*.75)type='SPRING';
    else if(cur.high>high&&cur.close<high&&upper>body*.75)type='UTAD';
    else if(cur.close>high&&cur.close>cur.open&&volumeOK&&cur.volume>avg*1.6)type='SOS';
    else if(cur.close<low&&cur.close<cur.open&&volumeOK&&cur.volume>avg*1.6)type='SOW';
    return type?{type,high:cur.high,low:cur.low,close:cur.close,boxHigh:high,boxLow:low,lookback}:null;
  }
  return {eventAt};
});

'use strict';

const {candles}=require('./paper-trigger-fixture.cjs');
const end=1797691500;
const clock=end*1000+25000;
function sample(setup,tf='5m',side='LONG',symbol='TESTUSDT') {
  const rows=candles({setup:'E2',symbol,tf,end});
  const set=(i,open,high,low,close)=>Object.assign(rows[i],{open,high,low,close});
  for(let i=0;i<25;i++) set(i,100,100.5,99.5,100);
  if(setup==='E1'){
    set(15,100,100.6,98.3,99.8);
    set(24,100.1,101.5,100,101.35);
  } else if(setup==='E2'){
    set(19,100,101.4,99.9,101.2);
    for(let i=20;i<=22;i++) set(i,101.2,101.6,100.9,101.1);
    set(23,101.1,101.12,100.48,100.6);
    set(24,100.7,101.36,100.68,101.3);
  } else {
    set(18,100,103.5,99.9,103.25);
    set(19,103.25,103.3,101.9,102);
    set(20,102,102.1,100.45,101.3);
    set(21,101.3,101.4,100.85,101.25);
    set(22,101.25,101.35,100.8,101);
    set(23,101,101.1,100.78,100.9);
    set(24,100.9,101.54,100.82,101.45);
  }
  const width=parseInt(tf)*60000;
  return rows.map(b=>({...b,...(side==='SHORT'?{open:210-b.open,close:210-b.close,high:210-b.low,low:210-b.high,
      observedBuyQuote:100-b.observedBuyQuote}:{}),observedTrades:100,
    marketOpenTimeMs:b.time*1000,marketCloseTimeMs:b.time*1000+width-1,marketObservedAtMs:clock}));
}

function coin(side='LONG'){
  const d=side==='LONG'?1:-1;
  return {'oi:5m':2500000,'oi_trend:5m':3*d,'oi_trend:4h':30*d,
    'lsr:5m':d>0?0.91:2.1,'lsr_trend:5m':0,'lsr_trend:4h':0,
    'ema_trend:5m':2*d,'ema_trend:15m':4*d,'range_level:5m':1,'range_level:15m':1,
    'range_level:1h':4,'exp_btc:5m':2*d,'exp_btc:15m':3*d,'exp_btc:1h':2*d,
    'exp:5m':2*d,'exp:1m':d,'rsi:5m':53,'trades_minute:1m':1300,
    'trades_minute:5m':800,'trades:1D':2800000,'trades_level:1m':2,
    'funding_rate':0.00005,__tpsRatio:2.4,__panelRank:2,price:101};
}
module.exports={sample,coin,end,clock};

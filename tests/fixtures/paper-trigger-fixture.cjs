'use strict';
function candles({setup='E1',side='LONG',symbol='TESTUSDT',tf='5m',end=1800000}={}) {
  const step={'1m':60,'5m':300,'15m':900}[tf];
  const factory=(c,i)=>({time:end-(25-i)*step,marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:tf,
    open:c-0.03,close:c,low:c-0.12,high:c+0.12,volume:100,observedBuyQuote:62});
  let rows;
  if(setup==='E1'||setup==='E3'){
    rows=Array.from({length:25},(_,i)=>factory(i<12?(setup==='E3'?(i<8?100:106):(i%2===0?101.5:105.5)):106.75+(i%2)*0.15,i));
    Object.assign(rows[24],{open:106.95,close:107.20,low:106.80,high:107.25});
  }else{
    rows=Array.from({length:25},(_,i)=>factory(i<21?104.85:105.14,i));
    Object.assign(rows[21],{open:104.91,low:104.89,high:105.2,close:105.12});
    Object.assign(rows[22],{open:105.11,low:105.04,high:105.24,close:105.13});
    Object.assign(rows[23],{open:105.12,low:105.07,high:105.23,close:105.13});
    Object.assign(rows[24],{open:105.01,close:105.16,low:104.96,high:105.20});
  }
  return side==='LONG'?rows:rows.map(b=>({...b,open:220-b.open,close:220-b.close,low:220-b.high,high:220-b.low}));
}
module.exports={candles};

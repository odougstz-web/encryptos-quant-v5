'use strict';
// GET-only Binance USD-M public endpoints. Private Ledger export supplied locally.
const fs=require('node:fs'),path=require('node:path');
const [file,dir]=process.argv.slice(2);
const positions=Object.values(JSON.parse(fs.readFileSync(file)));
const stamp=t=>t<1e11?t*1000:t;
const cutoff=1797952080000;
fs.mkdirSync(dir,{recursive:true,mode:0o700});
async function capture(symbol,key,end,limit){
  const filename=path.join(dir,symbol+(key==='1m'?'':'.'+key));
  if(fs.existsSync(filename))return;
  const route={oi:'futures/data/openInterestHist?period=15m',lsr:'futures/data/globalLongShortAccountRatio?period=15m',
    fund:'fapi/v1/fundingRate?limit=50'}[key]||'fapi/v1/klines?interval='+key;
  const url='https://fapi.binance.com/'+route+'&symbol='+symbol+'&endTime='+(end-1)+(key==='fund'?'':'&limit='+limit);
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error(symbol+' '+key+' HTTP '+r.status);
  const rows=await r.json();
  if(!Array.isArray(rows)||!rows.length||rows.some(x=>x.symbol&&x.symbol!==symbol))throw Error('Invalid '+url);
  fs.writeFileSync(filename,JSON.stringify(rows),{flag:'wx',mode:0o600});
}
(async()=>{
  await capture('BTCUSDT','1h',cutoff,500);
  for(const coin of ['SKYAI','USELESS','RIVER','POWER','BMT','INIT','FIGHT']){
    const symbol=coin+'USDT';
    const last=Math.max(...positions.filter(v=>v.symbol===symbol&&v.status==='CLOSED'&&stamp(v.closedAt)<=cutoff)
      .map(v=>stamp(v.openedAt)));
    if(!Number.isFinite(last))throw Error('Missing Ledger '+symbol);
    const end=coin==='SKYAI'?cutoff:Math.floor(last/60000)*60000+720*60000;
    for(const key of ['1m','15m','oi','lsr','fund','1h','4h','1d']){
      const limit=key==='1m'?1500:['1h','4h','1d'].includes(key)?(['POWER','FIGHT'].includes(coin)?1500:300):500;
      await capture(symbol,key,end,limit);
    }
  }
})().catch(err=>{console.error(err.message);process.exitCode=1;});

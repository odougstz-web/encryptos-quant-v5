// node tools/replay-liquidity.cjs /tmp/eq-dec
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const watch = require('../js/strategy/liquidity-watch.js');
require('../js/ui/master-audit-hub.js');
const audit = globalThis.EncryptosMasterAuditHub.evaluateCandle12Agents;
const day = Date.parse('2026-12-18T00:00:00Z')/1000;
const rallies = [
  ['LISTA',500,.09547],['EDEN',930,.06156],['STAR',215,.03169],['MMT',830,.1347],
  ['ARX',745,.1724],['FF',745,.04525],['ICNT',545,.4498],['BAN',215,.04397]
];
const traps = [
  ['INIT',1797615900,.26823],['ZIL',1797615000,.0009149],['LISTA',1797614100,.12344],
  ['EDEN',1797612300,.08372],['INIT',1797609600,.25175],['ARX',1797608700,.2089],
  ['INIT',1797605100,.25863],['EDEN',1797605100,.08368],['LISTA',1797603300,.1207],
  ['STRK',1797597000,.04179],['KAVA',1797595200,.02528],['ICNT',1797594300,.516],
  ['ICNT',1797587100,.5029],['BAN',1797586200,.05463]
];
const read = (sym,tf,name) => JSON.parse(fs.readFileSync(process.argv[2]+'/'+sym+'-'+tf+'-'+name+'.json'));
function candles(sym,tf) {
  return read(sym,tf,'bars').map(k=>({
    time:k[0]/1000,open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[7],
    trades:+k[8],takerBuyVol:+k[10],observedBuyQuote:watch.observedBuy(k,true)
  }));
}
const at = sec=>new Date(sec*1000).toISOString().slice(11,16);
const pct = (a,b)=>+(100*(a/b-1)).toFixed(2);
const events = [];
const controls = [];
for (const sym of new Set([...rallies,...traps].map(x=>x[0]))) {
  const oi = new Map(read(sym,'15m','openInterestHist').map(r=>[r.timestamp/1000,+r.sumOpenInterest]));
  const lsr = new Map(read(sym,'15m','globalLongShortAccountRatio').map(r=>[r.timestamp/1000,+r.longShortRatio]));
  // Lag by a full quarter. No assumption that the sample at decision time was published.
  function context(closeSec) {
    const ts = Math.floor(closeSec/900)*900-900;
    const increase = oi.has(ts) && oi.has(ts-900) ? pct(oi.get(ts),oi.get(ts-900)) : null;
    const ratio=lsr.get(ts)??null;
    return {ts,oiChange15m:increase,globalLsr:ratio,
      risingOiShortMajority:increase!=null && increase>0 && ratio!=null && ratio>0 && ratio<1};
  }
  for (const tf of ['15m','5m']) {
    const rows = candles(sym,tf), btc = candles('BTC',tf), step=tf==='15m'?900:300;
    const end = rows.at(-1).time+step;
    assert.equal(end,1797624900);
    const states = rows.map((r,i)=>watch.inspect(rows.slice(Math.max(0,i-18),i+1),{
      side:'LONG',tf,asOfSec:r.time+step,minTakerRatio:1.15
    }));
    assert.ok(states.slice(18).every(x=>x.state!=='NO_DATA'), sym+' '+tf);
    // Other dates, same symbols. Count all events with an entire hour before Dec 18.
    for(let i=18;i<rows.length;i++){
      if(states[i].state!=='RECLAIM' || rows[i].time+step+3600>day) continue;
      const entry=rows[i+1].open;
      controls.push({sym,tf,context:context(rows[i].time+step),
        change1h:100*(rows[i+3600/step].close/entry-1)});
    }
    for(const [group,set] of [['alta',rallies],['trap',traps]]){
      for(const [name,stamp,px] of set){
        if(sym!==name)continue;
        const t=group==='alta'?day+Math.floor(stamp/100)*3600+stamp%100*60:stamp;
        const root=rows.findIndex(r=>r.time+step===t+900);
        assert.ok(root>=18);
        assert.equal(rows[root].close,px,sym+' '+tf+' '+stamp);
        // Fixed one-hour observation from the dossier close, independent of peak.
        const stop=root+3600/step;
        const signal=states.findIndex((s,i)=>i>root && i<=stop && s.state==='RECLAIM');
        if(tf==='5m'){
          const quarters=watch.closedQuarters(rows.slice(0,root+1),tf,t+900);
          const native=candles(sym,'15m').filter(b=>b.time<=t).slice(-19);
          const options={tf:'15m',side:'LONG',asOfSec:t+900,minTakerRatio:1.15};
          assert.equal(watch.inspect(quarters,options).state,watch.inspect(native,options).state);
        }
        const event={sym,group,tf,closeUTC:at(t+900),state:states[root].state,context:context(t+900),
          observedMin:Math.min(60,(rows.length-1-root)*step/60),recovery:null};
        // Offline approximation only, without today's fitted model or eAssets overrides.
        const classify = i=>audit(rows.slice(0,i+1),i,btc.filter(b=>b.time<=rows[i].time),
          {side:'LONG',isNearLive:false,botCfg:{minTakerRatio:1.15}});
        if(tf==='15m'){
          for(let i=root;i<=stop && i<rows.length;i++){
            const a=classify(i);
            if(a.triggerType==='SEM_GATILHO')continue;
            const detail={closeUTC:at(rows[i].time+step),trigger:a.triggerType,
              verdict:a.verdict,ok12:a.okCount,vetoes:a.hardVetos};
            event.firstTrigger ??= detail;
            if(a.verdict==='ENTRARIA'){
              event.firstEligible=detail;
              break;
            }
          }
        }
        if(signal>=0){
          const bar=rows[signal], decision=bar.time+step;
          const a=classify(signal);
          event.recovery={timeUTC:at(decision),swept:states[signal].swept,anchorUTC:at(states[signal].anchorSec),
            trigger:a.triggerType,verdict:a.verdict,vetoes:a.hardVetos,
            context:context(decision)};
        }
        events.push(event);
      }
    }
  }
}
const summary=[];
for(const tf of ['15m','5m']){
  const other=controls.filter(r=>r.tf===tf);
  for(const group of ['alta','trap']){
    const cases=events.filter(r=>r.tf===tf&&r.group===group);
    summary.push({tf,group,n:cases.length,fullHour:cases.filter(r=>r.observedMin===60).length,
      watch:cases.filter(r=>r.state.startsWith('WATCH')).length,
      recovery:cases.filter(r=>r.recovery).length});
  }
  const shortMajority=other.filter(r=>r.context.risingOiShortMajority);
  summary.push({tf,group:'before',events:other.length,nonPositive1h:other.filter(r=>r.change1h<=0).length,
    risingOiShortMajority:shortMajority.length,nonPositiveSubset:shortMajority.filter(r=>r.change1h<=0).length});
}
console.log(JSON.stringify({summary,events,controls},null,2));

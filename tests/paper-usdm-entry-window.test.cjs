'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {fetchPaperEntryKlines,auditCandidateFull,mergeRuntimeConfig} = require('../cloud-worker/telegram-top3-notifier.js');

const end = 1799999700000; // exact 5m boundary at a fixed clock
function windowFor(tf=300, count=42, boundary=end) {
  const rows = [];
  for (let i=count-1;i>=0;i--) {
    const t=boundary-i*tf*1000;
    rows.push([t,'100','102','99','101','80',t+tf*1000-1,'8000',190,'45','4500','0']);
  }
  return rows;
}
const reply = (data,status=200) => ({ok:status===200,status,json:async()=>data});

test('actual Worker Paper loader uses exact USD-M and never promotes a contextual tape', async()=> {
  const originalFetch=global.fetch, originalClock=Date.now;
  let clock=end+20, mode='healthy', calls=[];
  Date.now=()=>clock;
  global.fetch=async raw=>{
    const url=new URL(raw);
    calls.push(raw);
    if(url.hostname==='fapi.binance.com'){
      if (mode==='denied') return {...reply(null,451),headers:{get:name=>name==='retry-after'?'240':null}};
      const rows=windowFor(300,42,Math.floor(clock/300000)*300000);
      if(url.searchParams.has('endTime')) return mode==='repair-refused' ? reply(null,451) : reply(rows.slice(0,-1));
      if(mode==='gap' || mode==='no-budget' || mode==='repair-refused') rows.splice(rows.length-6,1);
      if(mode==='bad-close') rows.at(-3)[6] -= 1;
      if(mode==='duplicate') rows.splice(rows.length-4,0,rows.at(-4));
      return reply(rows);
    }
    assert.equal(url.hostname,'data-api.binance.vision');
    return reply(windowFor(300,42,Math.floor(clock/300000)*300000));
  };
  try {
    let budget={remaining:4};
    let market=await fetchPaperEntryKlines('RIVERUSDT','5m',60,budget);
    assert.equal(market.audit.source,'DIRECT_USD_M');
    assert.equal(calls.length,1);
    assert.equal(budget.remaining,4);
    assert.equal(market.rows.at(-2).marketSource,'BINANCE_USDM');
    await fetchPaperEntryKlines('RIVERUSDT','5m',60,budget);
    assert.equal(calls.length,1);
    clock=end+300001;
    market=await fetchPaperEntryKlines('RIVERUSDT','5m',60,budget);
    assert.equal(market.audit.source,'DIRECT_USD_M');
    assert.equal(calls.length,2,'never use the prior open as current after rollover');

    calls=[];mode='gap';
    market=await fetchPaperEntryKlines('INITUSDT','5m',60,budget);
    assert.equal(market.audit.source,'RECOVERED_USD_M_CLOSED_WINDOW');
    assert.equal(market.audit.repair,'RECOVERED');
    assert.equal(market.rows.at(-2).time*1000,end);
    assert.equal(budget.remaining,3);
    assert.equal(calls.length,2);
    assert.equal(new URL(calls[1]).searchParams.get('endTime'),String(end+300000-1));

    calls=[];mode='bad-close';
    market=await fetchPaperEntryKlines('MMTUSDT','5m',60,{remaining:0});
    assert.equal(market.audit.failure,'USD_M_CONTIGUOUS_CLOSES_MISSING');
    assert.equal(market.audit.repair,'USD_M_REPAIR_BUDGET');
    assert.equal(market.audit.source,null,'nominal USD-M is not enough');
    assert.equal(calls.length,1);

    calls=[];mode='duplicate';
    market=await fetchPaperEntryKlines('BADCUSDT','5m',60,budget);
    assert.equal(market.audit.failure,'USD_M_INVALID_PAYLOAD');
    assert.equal(market.rows.at(-1).marketSource,'BINANCE_SPOT');
    assert.equal(market.audit.source,null);

    calls=[];mode='denied';
    market=await fetchPaperEntryKlines('POWERUSDT','5m',60,budget);
    assert.equal(market.audit.failure,'USD_M_HTTP_451');
    assert.equal(market.audit.repair,null);
    assert.equal(market.audit.source,null);
    assert.equal(market.audit.contextMarket,null);
    assert.deepEqual(market.rows,[]);
    assert.equal(calls.length,1);
    assert.match(calls[0],/fapi\.binance\.com/);
    assert.ok(calls.every(u=>!u.includes('endTime=')));

    calls=[];mode='healthy';
    market=await fetchPaperEntryKlines('RIVERUSDT','5m',60,budget);
    assert.equal(market.audit.source,'DIRECT_USD_M','fresh official cache stays eligible during backoff');
    assert.equal(calls.length,0);
    market=await fetchPaperEntryKlines('FRAXUSDT','5m',60,budget);
    assert.equal(market.audit.failure,'USD_M_HTTP_451');
    assert.equal(market.audit.repair,'USD_M_PRIMARY_BACKOFF');
    assert.equal(market.audit.source,null);
    assert.equal(calls.length,0,'no Spot or secondary market during a refusal');
    const candidate=await auditCandidateFull('FRAXUSDT',{price:1},[],{}, {},mergeRuntimeConfig({onlyBinanceAlpha:false}),{preferredSide:'SHORT'});
    assert.equal(candidate.veto,'USD_M_HTTP_451');
    assert.equal(candidate.coverageStatus,'DATA_UNAVAILABLE');
    assert.equal(candidate.signal,null);
    assert.equal(candidate.radarEntry,null);
    assert.equal(calls.length,0,'failed read cannot start macro/phase/flow analysis');

    clock+=181000;
    calls=[];
    market=await fetchPaperEntryKlines('FRAXUSDT','5m',60,budget);
    assert.equal(market.audit.repair,'USD_M_PRIMARY_BACKOFF','honors Retry-After longer than base backoff');
    assert.equal(calls.length,0);
    clock+=60000;
    calls=[];
    market=await fetchPaperEntryKlines('FRAXUSDT','5m',60,budget);
    assert.equal(market.audit.source,'DIRECT_USD_M');
    assert.equal(market.audit.failure,null);
    assert.equal(calls.length,1);
    assert.match(calls[0],/fapi\.binance\.com/);

    calls=[];mode='repair-refused';
    market=await fetchPaperEntryKlines('GAPUSDT','5m',60,budget);
    assert.equal(market.audit.failure,'USD_M_HTTP_451','repair refusal supersedes an ordinary gap');
    assert.equal(market.audit.repair,'USD_M_HTTP_451');
    assert.deepEqual(market.rows,[]);
    assert.equal(calls.length,2);
    assert.ok(calls.every(url=>new URL(url).hostname==='fapi.binance.com'));
  } finally { global.fetch=originalFetch; Date.now=originalClock; }
});

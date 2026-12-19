'use strict';
// Offline only. No network, orders or database writes. Private captures stay outside Git.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const execution = require('../js/strategy/paper-execution.js');
const proposed = require('../js/strategy/shared-e123-decision.js');
const revisions = ['448302c','53bfe90','4082657','working'];
const step = {'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const round = x => Math.round(x*1e6)/1e6;
const base = path.resolve(__dirname,'..');
const scripts = [
  'ml/feature-vec16','ml/pattern-scorer','ml/champion-playbook-engine','market/indicators',
  'market/market-feeds','market/feature-matrix','strategy/surf-exit','strategy/wyckoff-catalog',
  'strategy/adaptive-leverage-risk','strategy/institutional-trap-engine','strategy/backtest-engine',
  'strategy/futures-6pillars-enhancer','strategy/phases-f1-f6','market/trendlines-ltb',
  'strategy/btc-regime-bots','ui/forca-btc-lenses','ui/curadoria-c1c3','ui/super-ensemble-panel'
];
function loadRevision(ref) {
  if (!revisions.includes(ref)) throw Error('unknown revision');
  const files = ref==='448302c'||ref==='53bfe90' ? scripts :
    ['core/engine-control-config','strategy/shared-e123-decision',...scripts];
  const available=ref==='working'?null:new Set(execFileSync('git',['ls-tree','-r','--name-only',ref],{cwd:base,encoding:'utf8'}).split('\n'));
  const modules = files.filter(f=>available?available.has('js/'+f+'.js'):fs.existsSync(path.join(base,'js/'+f+'.js'))).map(file=>{
    const f='js/'+file+'.js';
    const body=ref==='working'?fs.readFileSync(path.join(base,f),'utf8'):
      execFileSync('git',['show',ref+':'+f],{cwd:base,encoding:'utf8'});
    return new vm.Script(body,{filename:ref+'/'+f});
  });
  return (ms,recorded,config)=>{
    class Clock extends Date {
      constructor(...args){ super(...(args.length?args:[ms])); }
      static now(){ return ms; }
    }
    const sandbox = {
      Date:Clock, setTimeout:()=>0, setInterval:()=>0, clearTimeout(){},clearInterval(){},
      console:{log(){},warn(){},error(){}},addEventListener(){},dispatchEvent(){},
      localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
      fetch: async input=>{
        const url=new URL(input);
        const q=url.searchParams;
        const bars=url.hostname==='fapi.binance.com' && url.pathname==='/fapi/v1/klines'
          ? recorded[q.get('symbol')]?.[q.get('interval')] : null;
        return {ok:!!bars,status:bars?200:404,json:async()=>bars?.slice(-Number(q.get('limit')))};
      }
    };
    sandbox.window=sandbox;
    const ctx=vm.createContext(sandbox);
    for (const mod of modules) mod.runInContext(ctx,{timeout:5000});
    if (ctx.EncryptosEngineControl) ctx.EncryptosEngineControl={...ctx.EncryptosEngineControl,getConfig:()=>config};
    return ctx;
  };
}

function getRows(folder,symbol,tf,ms){
  if (!/^[A-Z0-9]+USDT$/.test(symbol)||!step[tf]||!Number.isSafeInteger(ms)) throw Error('invalid key');
  const end=Math.floor(ms/step[tf])*step[tf]+(tf==='1m'?91*step['1m']:0);
  const file=path.join(folder,symbol+'_'+tf+'_'+end+'.json');
  if (!fs.existsSync(file)) return [];
  const rows=JSON.parse(fs.readFileSync(file,'utf8'));
  return rows.every((k,i)=>k[0]===end-(rows.length-i)*step[tf] && k[6]===k[0]+step[tf]-1 &&
    [1,2,3,4,7,8,10].every(j=>k[j]!=null && k[j]!=='' && Number.isFinite(+k[j])) &&
    +k[3]>0 && +k[3]<=Math.min(+k[1],+k[4]) && +k[2]>=Math.max(+k[1],+k[4]))?rows:[];
}
function closedRows(raw,symbol,tf,ms) {
  return raw.filter(k=>k[6]<ms).map(k=>({
    time:k[0]/1000,open:+k[1],high:+k[2],low:+k[3],close:+k[4],
    marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:tf,
    marketOpenTimeMs:k[0],marketCloseTimeMs:k[6],marketObservedAtMs:ms,
    volume:+k[7],observedBuyQuote:+k[10],observedTrades:k[8]
  }));
}
// Use the last known observation, never the final OHLC of the incomplete candle.
// This prefix is a sensitivity check only: ticks inside the last minute are lost.
function prefix(raw,minutes,tf,ms,mark) {
  const start=Math.floor(ms/step[tf])*step[tf];
  const known=minutes.filter(b=>b[0]>=start && b[6]<ms);
  if (!raw.length || !Number.isFinite(mark) || mark<=0) return [];
  const open=known[0]?.[1]??mark;
  const sum=i=>known.reduce((n,k)=>n+Number(k[i]),0);
  const live=[start,open,Math.max(mark,...known.map(k=>+k[2])),Math.min(mark,...known.map(k=>+k[3])),
    mark,sum(5),start+step[tf]-1,sum(7),sum(8),sum(9),sum(10),0];
  return [...raw.filter(k=>k[6]<ms),live];
}

// Pair the same structural plan, cost model and ladder across all versions.
// Conservative ambiguity: original stop first; after a protection, check the
// tightened stop before proceeding to the next target. No fill at the high.
function walkPlan(plan, minutes, ms, cfg) {
  const {entry,stop,liq1,liq2,target,side,leverage}=plan||{};
  const sign=side==='LONG'?1:side==='SHORT'?-1:0;
  if (!sign||![entry,stop,liq1,liq2,target,leverage].every(v=>Number.isFinite(v)&&v>0) ||
      ![entry-stop,liq1-entry,liq2-liq1,target-liq2].every(v=>sign*v>0) ||
      !Number.isFinite(cfg?.partialTakePct)||!Number.isFinite(cfg.beTriggerRoePct)) return null;
  const full=minutes.filter(b=>b[0]>=ms && b[6]<ms+90*60000);
  if (!full.length || full[0][0]!==Math.ceil(ms/60000)*60000 ||
      full.at(-1)[6]+1!==Math.floor((ms+90*60000)/60000)*60000 ||
      full.some((b,i)=>b[0]!==full[0][0]+i*60000||b[6]!==b[0]+59999)) return null;
  const risk=execution.size(entry,stop,1000,1,leverage);
  if (!risk) return null;
  const unit=risk.riskUsd/risk.qty;
  let pos={entry,stop,liq1,liq2,target,side,leverage,remaining:1,stage:0,
    partialTakePct:cfg.partialTakePct,beTriggerRoePct:cfg.beTriggerRoePct};
  let pnl=0,ambiguous=false,firstTouch=null,stopTouched=false;
  const touches=(extreme,level)=>sign*(extreme-level)>=0;
  const lock=entry*(1+sign*0.0015/2)/(1-sign*0.0015/2);
  const be=sign*Math.max(sign*lock,sign*entry+entry*cfg.beTriggerRoePct/leverage/100);
  for(const b of full){
    const adverse=+(sign>0?b[3]:b[2]), favorable=+(sign>0?b[2]:b[3]);
    if(touches(stop,adverse)) stopTouched=true;
    if(!firstTouch) firstTouch=touches(stop,adverse)?'STOP':touches(favorable,liq1)?'LIQ1':null;
  }
  function advance(px,at) {
    const next=execution.step(pos,px,null,cfg);
    for(const event of next.events) if(event.fraction>0) pnl+=execution.leg(side,entry,px,event.fraction).netUsd;
    Object.assign(pos,next);
    if(!next.close) return null;
    pnl+=execution.leg(side,entry,px,pos.remaining).netUsd;
    return {firstTouch,stopTouched,ambiguous,exit:next.close,at,r:round(pnl/unit)};
  }
  for(const b of full){
    const adverse=+(sign>0?b[3]:b[2]), favorable=+(sign>0?b[2]:b[3]);
    const levels=[!pos.beLocked&&cfg.beTriggerRoePct>0?be:null,pos.stage<1?liq1:null,
      pos.stage<2?liq2:null,target].filter(v=>v!==null&&touches(favorable,v)).sort((a,b)=>sign*(a-b));
    if(touches(pos.stop,adverse)){
      if(levels.length) ambiguous=true;
      return advance(touches(pos.stop,+b[1])?+b[1]:pos.stop,b[6]);
    }
    for(const level of levels){
      const closed=advance(level,b[6]);
      if(closed) return closed;
      if(touches(pos.stop,adverse)){
        ambiguous=true;
        return advance(pos.stop,b[6]);
      }
    }
  }
  return {firstTouch,stopTouched,ambiguous,exit:'OPEN_AT_90M',at:null,r:null};
}

function summarize(items) {
  const unique=new Map();
  for (const row of items) if(!unique.has(row.key)) unique.set(row.key,row);
  const cases=[...unique.values()];
  const results=cases.filter(row=>row.outcome);
  const closed=results.filter(row=>Number.isFinite(row.outcome.r)).sort((a,b)=>a.outcome.at-b.outcome.at);
  let equity=0,peak=0,dd=0;
  for(const {outcome} of closed) {
    equity+=outcome.r; peak=Math.max(peak,equity); dd=Math.max(dd,peak-equity);
  }
  const delays=cases.map(row=>row.delay).filter(Number.isFinite);
  return {unique:cases.length,plans:results.length,closed:closed.length,
    stopFirst:results.length?results.filter(r=>r.outcome.firstTouch==='STOP').length:null,
    stopTouched:results.length?results.filter(r=>r.outcome.stopTouched).length:null,
    ambiguous:results.filter(r=>r.outcome.ambiguous).length,
    netR:closed.length?round(equity):null,drawdownR:closed.length?round(dd):null,
    meanDelayBars:delays.length?round(delays.reduce((a,b)=>a+b,0)/delays.length):null};
}

function partialCandidate(event) {
  const a=event.p?.signalAudit,m=a?.metrics;
  if (!m || a.capturedAt>event.ms || a.symbol!==event.symbol || a.timeframe!==event.tf ||
      !a.bucket || !a.bucketState || ![m.oiTrend,m.expBtc5m,m.tradesPerMinute,m.hftRatio].every(Number.isFinite)) return null;
  const levels=[...String(a.accumulation).matchAll(/(15M|5M|1H|4H|1D)·R(\d)/g)];
  const ranges=Object.fromEntries(levels.map(x=>[x[1].toLowerCase(),Number(x[2])]));
  const accum={label:a.accumulation,r4h:ranges['4h'],r1h:ranges['1h'],
    maxRng:levels.length?Math.max(...Object.values(ranges)):null,
    hasHtfAccum:levels.some(x=>x[1]!=='5M'&&Number(x[2])>=3)};
  return {symbol:event.symbol,price:a.plan?.entry,bucket:a.bucket,bucketState:a.bucketState,
    oiEff:m.oiTrend,oiTr4h:m.oi4h,eb5:m.expBtc5m,trMin1:m.tradesPerMinute,tpsRatio:m.hftRatio,
    accum,hasSolidCause:accum.hasHtfAccum||undefined,isBinanceAlpha:a.alpha,lsrTr5:m.lsrTrend5m,
    ensembleScore:a.ensembleScore,lsrSqueezeActive:a.lenses?.some(x=>x.includes('Squeeze')),
    rawCoin:{'oi_trend:5m':m.oiTrend,'oi_trend:4h':m.oi4h,'exp_btc:5m':m.expBtc5m,
      'lsr_trend:5m':m.lsrTrend5m,'trades_minute:1m':m.tradesPerMinute}};
}

async function replay(folder) {
  const events=JSON.parse(fs.readFileSync(path.join(folder,'events.json'),'utf8'));
  const versions=revisions.map(loadRevision);
  const current=versions[2](0,{},{}).EncryptosE123Decision;
  const report={mode:'OFFLINE_PARTIAL_NO_EXECUTION',revisions,rows:[],summary:{}};
  for(const event of events){
    const {id,symbol,ms,side,p}=event;
    const minutes=getRows(folder,symbol,'1m',ms);
    const candidate=partialCandidate(event);
    for(const tf of ['5m','15m']){
      const raw=getRows(folder,symbol,tf,ms);
      const closed=closedRows(raw,symbol,tf,ms);
      const observation={symbol,tf,side,asOfSec:Math.floor(ms/1000),triggerOpenSec:closed.at(-1)?.time,candles:closed};
      const key=[symbol,side,tf,Math.floor(ms/step[tf])].join(':');
      const results=[current,proposed].map(engine=>{
        const proof=engine.buildPaperTriggerEvidence(observation);
        if(proof.status!=='PASS')return {status:proof.status,reason:proof.reason};
        const fit=engine.validatePaperTrigger(proof,{symbol,side,tf,setup:proof.setup,entry:p?.entry,
          stop:event.tf===tf?p?.signalAudit?.plan?.stop:undefined,asOfSec:observation.asOfSec});
        return {status:proof.status,kind:proof.triggerKind,setup:proof.setup,
          priceFit:p?.entry?fit.ok:null,reason:fit.reason||null};
      });
      const row={id,symbol,ms,tf,key,recordedTf:event.tf,main:results[0],proposed:results[1],
        operational:'INCONCLUSIVE',reason:'NO_ALIGNED_NATIVE_SNAPSHOT_OR_RESERVATION_STATE'};
      // A partial reconstruction is not permission to qualify a trade.
      if(candidate && event.tf===tf && side==='LONG'){
        const plan=p.signalAudit.plan;
        const tape={ [symbol]:{},BTCUSDT:{[tf]:getRows(folder,'BTCUSDT',tf,ms)} };
        for(const period of [tf,'1h','4h','1d']){
          tape[symbol][period]=prefix(getRows(folder,symbol,period,ms),minutes,period,ms,plan.entry);
        }
        if(tape[symbol][tf].length>=45){
          row.panels={};
          for (const [i,create] of versions.entries()){
            const cfg=p.engineControlSnapshot??{mtf:{entryTf:tf}};
            const ctx=create(ms,tape,cfg);
            const out=await ctx.EncryptosSuperEnsemble.auditCoinAcross3Engines(structuredClone(candidate),tf,tape.BTCUSDT[tf]);
            row.panels[revisions[i]]={ready:out.readyToEnter,setup:out.chosenEngine?.id?.slice(0,2),stop:out.plan?.stop??null,
              reason:out.shieldVeto||out.structureAudit?.entryDecision?.status||null};
          }
        }
        const cfg=p.engineControlSnapshot?.risk;
        if (cfg?.stopMode==='STRUCTURAL' && p.engineControlSnapshot.updatedAt<=ms)
          row.outcome=walkPlan({...plan,side,leverage:p.leverage},minutes,ms,cfg);
      }
      report.rows.push(row);
    }
  }
  for (const tf of ['5m','15m']) {
    const group=report.rows.filter(row=>row.tf===tf);
    const panels=group.filter(row=>row.panels);
    const counts=rows=>({n:rows.length,main:rows.filter(r=>r.main.status==='PASS').length,
      proposal:rows.filter(r=>r.proposed.status==='PASS').length,
      insufficient:rows.filter(r=>r.proposed.status==='INSUFFICIENT_DATA').length});
    report.summary[tf]={...counts(group),native:counts(group.filter(r=>r.recordedTf===tf)),
      pre19:counts(group.filter(r=>r.ms<Date.parse('2026-12-19T03:00:00Z'))),
      dec19:counts(group.filter(r=>r.ms>=Date.parse('2026-12-19T03:00:00Z'))),
      partialPanels:panels.length,lit:Object.fromEntries(revisions.map(r=>[r,panels.filter(x=>x.panels[r].ready).length])),
      referencePlans:summarize(group.filter(r=>r.outcome)),
      additionalGeometry:group.filter(r=>r.main.status!=='PASS'&&r.proposed.status==='PASS').map(r=>r.id)};
  }
  return report;
}
if(require.main===module) replay(process.argv[2]).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports={replay,walkPlan,summarize,closedRows,prefix};

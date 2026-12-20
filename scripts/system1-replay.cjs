// node scripts/system1-replay.cjs [snapshot.json] — clone completo, sem rede.
// Cada snapshot deve conter dados observados até asOfMs, inclusive a vela parcial.
// Formato: {asOfMs, coins: {SYMBOL: eassets}, klines: {SYMBOL: {"5m": [...]}},
// tf, options, config}. Klines seguem a ordem da resposta Binance em ms.
// Apenas classificação e auditoria gráfica. Nunca cria ordens ou envia mensagens.
const vm = require('node:vm');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const versions = [
  {
    "sha": "b4082aacb63f37bba626d110b769d26241bddad1",
    "pr": 41,
    "paths": [
      "js/ml/feature-vec16.js",
      "js/ml/pattern-scorer.js",
      "js/market/indicators.js",
      "js/market/market-feeds.js",
      "js/market/feature-matrix.js",
      "js/strategy/surf-exit.js",
      "js/strategy/wyckoff-catalog.js",
      "js/strategy/adaptive-leverage-risk.js",
      "js/strategy/institutional-trap-engine.js",
      "js/strategy/backtest-engine.js",
      "js/strategy/fractal-mtf-engine.js",
      "js/core/engine-control-config.js",
      "js/strategy/phases-f1-f6.js",
      "js/market/trendlines-ltb.js",
      "js/strategy/btc-regime-bots.js",
      "js/ui/curadoria-c1c3.js",
      "js/strategy/wyckoff-rules.js",
      "js/strategy/risk-guard.js",
      "js/ui/super-ensemble-panel.js"
    ]
  },
  {
    "sha": "40ca6092ed1a4ec26a2d1289c02c71e108562dd9",
    "pr": 57,
    "paths": [
      "js/ml/feature-vec16.js",
      "js/ml/pattern-scorer.js",
      "js/market/indicators.js",
      "js/market/market-feeds.js",
      "js/market/feature-matrix.js",
      "js/strategy/surf-exit.js",
      "js/strategy/wyckoff-catalog.js",
      "js/strategy/adaptive-leverage-risk.js",
      "js/strategy/institutional-trap-engine.js",
      "js/strategy/backtest-engine.js",
      "js/strategy/fractal-mtf-engine.js",
      "js/core/engine-control-config.js",
      "js/core/papertrade-decision-contract.js",
      "js/strategy/phases-f1-f6.js",
      "js/market/desk-technical-pack.js",
      "js/market/trendlines-ltb.js",
      "js/strategy/btc-regime-bots.js",
      "js/ui/curadoria-c1c3.js",
      "js/strategy/wyckoff-rules.js",
      "js/strategy/risk-guard.js",
      "js/ui/super-ensemble-panel.js"
    ]
  },
  {
    "sha": "fdd84c22295c7c6696837946d4f135d8b4d90fd4",
    "pr": 150,
    "paths": [
      "js/ml/feature-vec16.js",
      "js/ml/pattern-scorer.js",
      "js/market/indicators.js",
      "js/market/market-feeds.js",
      "js/market/feature-matrix.js",
      "js/strategy/surf-exit.js",
      "js/strategy/wyckoff-catalog.js",
      "js/strategy/adaptive-leverage-risk.js",
      "js/strategy/institutional-trap-engine.js",
      "js/strategy/backtest-engine.js",
      "js/strategy/fractal-mtf-engine.js",
      "js/core/engine-control-config.js",
      "js/strategy/phases-f1-f6.js",
      "js/strategy/shared-e123-decision.js",
      "js/market/trendlines-ltb.js",
      "js/strategy/btc-regime-bots.js",
      "js/ui/curadoria-c1c3.js",
      "js/strategy/paper-execution.js",
      "js/strategy/unified-paper-engine.js",
      "js/strategy/four-pillar-radar.js",
      "js/strategy/wyckoff-rules.js",
      "js/strategy/risk-guard.js",
      "js/strategy/liquidity-watch.js",
      "js/strategy/paper-entry-shadow.js",
      "js/ui/super-ensemble-panel.js"
    ]
  }
,{"sha":"e81783be4e9e8123038a87228d1cab099b9a0b1c","pr":"15dec","paths":["js/ml/feature-vec16.js","js/ml/pattern-scorer.js","js/market/indicators.js","js/market/market-feeds.js","js/market/feature-matrix.js","js/strategy/surf-exit.js","js/strategy/wyckoff-catalog.js","js/strategy/adaptive-leverage-risk.js","js/strategy/institutional-trap-engine.js","js/strategy/backtest-engine.js","js/strategy/phases-f1-f6.js","js/market/trendlines-ltb.js","js/strategy/btc-regime-bots.js","js/ui/curadoria-c1c3.js","js/strategy/wyckoff-rules.js","js/strategy/risk-guard.js","js/ui/super-ensemble-panel.js"]}];

function fixture() {
  const asOfMs = 1797470771407;
  const base = {price:100, 'oi_trend:5m':10,'oi_trend:4h':38,'exp_btc:5m':6,
    'exp:5m':3,'exp_btc:1h':2,'trades_minute:1m':900,__tpsRatio:3,'rsi:5m':55, 'lsr:5m':0.9};
  const coins = {TESTAUSDT:{...base,'range_level:5m':4}, TESTBUSDT:{...base},
    TESTCUSDT:{...base,'range_level:1h':4,'price_change:1D':16},
    COLDUSDT:{...base,'trades_minute:1m':70}, HOTUSDT:{...base,'rsi:5m':85,'rsi:15m':80}};
  coins.SLOWUSDT={...base,'trades_minute:1m':418,__tpsRatio:19.29};
  Object.values(coins).forEach((c,i)=>c.__panelRank=i+1);
  for(const coin of Object.values(coins)) for(const frame of ["1m","5m","15m","30m","1h","4h","1D","1d"]) {coin["ema_trend:"+frame]=1;coin["exp_btc:"+frame]??=2;coin["range_level:"+frame]??=1;}
  const klines = {};
  for(const sym of [...Object.keys(coins),'BTCUSDT']) {
    klines[sym]={};
    for(const [tf,minutes] of Object.entries({'1m':1,'5m':5,'15m':15,'1h':60,'4h':240,'1d':1440})){
      const step=minutes*60000;
      klines[sym][tf]=Array.from({length:300},(_,i)=>{
        const t=(Math.floor(asOfMs/step)-299+i)*step;
        const p=98.9+i*.002+Math.sin(i)*.08;
        return [t,p,i>=298?100.2:p+.2,p-.2,i>=298?100:p+.05,100,t+step-1,9900,200,65,6435,0];
      });
    }
  }
  return {asOfMs,coins,klines,tf:'5m',options:{onlyBinanceAlpha:false}};
}

async function replay({sha,pr,paths},snapshot,capture){
  const {asOfMs,coins,klines,tf,options,config}=structuredClone(snapshot);
  assert(Number.isSafeInteger(asOfMs) && asOfMs>1e12 && coins && klines && tf);
  const missing=new Set();
  const ctx=vm.createContext({
    Date:class extends Date {static now(){return asOfMs} constructor(...a){super(...(a.length?a:[asOfMs]))}},
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    fetch:async url=>{
      const u=new URL(url), q=u.searchParams, sym=q.get('symbol'), frame=q.get('interval');
      const rows=klines[sym]?.[frame];
      if(!u.pathname.endsWith('/klines') || !rows?.length){
        missing.add(sym+'/'+frame); return {ok:false,status:404};
      }
      return {ok:true,status:200,json:async()=>structuredClone(rows.slice(-Number(q.get('limit'))))};
    }
  });
  for(const frames of Object.values(klines)) for(const rows of Object.values(frames))
    rows.forEach((r,i)=>assert(Number(r[0])<=asOfMs && (!i || Number(rows[i-1][0])<Number(r[0])), 'Vela futura ou fora de ordem'));
  ctx.window=ctx; ctx.addEventListener=()=>{}; ctx.setInterval=()=>0;
  for(const path of paths){
    const src=execFileSync('git',['show',sha+':'+path],{encoding:'utf8',maxBuffer:8e6});
    let code=src;
    if(capture && pr==='15dec' && path==='js/ui/super-ensemble-panel.js'){
      // Expõe o despachante histórico apenas no sandbox. Nenhum storage persistente.
      code=src.replace('VERSION: VERSION,','dispatchOffline: dispatchToPaperBot, VERSION: VERSION,');
      ctx.EncryptosPaperTelegram={openPaperPosition(order,opts){
        assert.equal(opts.manual,false);
        capture(structuredClone(order));
      }};
    }
    vm.runInContext(code,ctx,{filename:path,timeout:5000});
  }
  if(config && ctx.EncryptosEngineControl) ctx.EncryptosEngineControl.applyRemote(config);
  if(!config && !process.argv[2] && ctx.EncryptosE123Decision?.readPaperInputs) for(const coin of Object.values(coins)) coin.__paperInputs=ctx.EncryptosE123Decision.readPaperInputs(coin,asOfMs);
  const panel=ctx.EncryptosSuperEnsemble;
  const funnel=panel.evaluateSuperFunnel(coins,options);
  const audit=[];
  for(const item of funnel.top5Seed){
    const a=await panel.auditCoinAcross3Engines(item,tf);
    if(capture && pr==="15dec" && a.readyToEnter) panel.dispatchOffline(a,false);
    audit.push({symbol:item.symbol,bucket:item.bucket,state:item.bucketState,score:item.ensembleScore,
      engine:a.chosenEngine?.id,ready:a.readyToEnter,reason:a.reason,plan:a.plan});
  }
  return {pr,sha,qualified:funnel.allQualified.map(x=>x.symbol),audit,missing:[...missing]};
}

// Teste isolado da gestão histórica. Quantidade inicial normalizada para 100.
function management({sha,pr}) {
  const path='js/core/paperbot-telegram-live.js';
  const src=execFileSync('git',['show',sha+':'+path],{encoding:'utf8'});
  const start=src.indexOf('function calcLeg');
  const end=src.indexOf('function auditLiveVacuum',start);
  assert(start>=0 && end>start);
  const pos={side:'LONG',entry:100,stop:98,liq1:103,liq2:106,target:110,leverage:10,
    qtyInitial:100,qtyOpen:100,realizedUsd:0,partials:[],beTriggerRoePct:12,maxFavorablePct:0};
  const env=vm.createContext({cfg:{partialTakePct:25},runtime:{equity:10000},saveAll(){},
    COST_PCT:Number(src.match(/const COST_PCT = ([0-9.]+)/)[1]),
    closePaperPosition(id,price,reason){env.exit={price,reason}}});
  vm.runInContext(src.slice(start,end),env);
  const trace=[];
  for(const price of [101.3,103,106,110]){
    env.evaluatePositionTick(pos,price);
    trace.push({price,stop:pos.stop,remainingBeforeClose:pos.qtyOpen});
  }
  assert.equal(pos.stop,103);
  assert.equal(env.exit.price,110);
  assert.equal(pos.qtyOpen,pr==='15dec'?50:98.5);
  return {pr,trace,exit:env.exit};
}

module.exports={fixture,replay,legacy:versions.find(v=>v.pr==="15dec")};
if(require.main===module) (async()=>{
  const file=process.argv[2];
  const snapshot=file?JSON.parse(fs.readFileSync(file,'utf8')):fixture();
  const results=[];
  for(const version of versions) results.push(await replay(version,snapshot));
  if(!file) for(const r of results){
    assert.deepEqual([...r.qualified].sort(), (r.pr===150?[]:['SLOWUSDT']).concat(['TESTAUSDT','TESTBUSDT','TESTCUSDT']));
    assert.equal(r.audit.filter(a=>a.ready).length,r.pr===150?2:4);
    assert.equal(r.missing.length,0);
    assert(!r.qualified.includes('COLDUSDT') && !r.qualified.includes('HOTUSDT'));
  }
  console.log(JSON.stringify({source:file?'snapshot':'synthetic',stage:'panel_only',results,syntheticManagement:file?undefined:versions.filter(v=>v.pr!==150).map(management)},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});

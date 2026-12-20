'use strict';
// Conta simulada independente. Nenhuma chave de corretora ou função de envio de ordens.
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {legacy,fixture}=require('../scripts/system1-replay.cjs');
const {setTimeout:wait}=require('node:timers/promises');
const namespace='system1_paper_15m_v1';
const revision=process.env.GITHUB_SHA || 'local';
const db=String(process.env.FIREBASE_DB_URL||'').trim().replace(/\/+$/,'');
const key='eq5_paperbot_live_positions_v1';
const fresh=(ts,now)=>Number.isSafeInteger(ts)&&ts<=now&&now-ts<90000;

async function firebase(path,body){
  if(body!==undefined) assert.equal(path,namespace);
  const url=new URL(db+'/encryptos_v5/'+path+'.json');
  assert(url.protocol==='https:' && /\.(firebaseio\.com|firebasedatabase\.app)$/.test(url.hostname));
  if(process.env.FIREBASE_SECRET) url.searchParams.set('auth',process.env.FIREBASE_SECRET);
  const r=await fetch(url,{method:body===undefined?'GET':'PUT',redirect:'error',
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
    body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok) throw Error('DB_HTTP_'+r.status);
  return body===undefined?r.json():r.body?.cancel();
}
function enabled(cfg){
  const o=cfg?.operational??cfg;
  if(typeof o?.paused==='boolean') return !o.paused;
  if(typeof o?.enabled==='boolean') return o.enabled;
  return o?.botActive===true;
}
let blockedUntil=0;
async function market(route,params){
  if(Date.now()<blockedUntil) throw Error('USD_M_UNAVAILABLE');
  const url=new URL('https://fapi.binance.com/fapi/v1/'+route);
  url.search=new URLSearchParams(params);
  const r=await fetch(url,{signal:AbortSignal.timeout(6500),redirect:'error'});
  if([418,429,451].includes(r.status)) blockedUntil=Date.now()+Math.max(180,Number(r.headers.get('retry-after'))||0)*1000;
  if(!r.ok) throw Error('USD_M_HTTP_'+r.status);
  return r.json();
}
function source(path){
  return execFileSync('git',['show',legacy.sha+':'+path],{encoding:'utf8',maxBuffer:8000000});
}
function engine(previous,read,clock=Date.now){
  const memory=new Map();
  if(previous){
    assert(previous.version===1 && Number.isFinite(previous.account?.equity));
    const a=previous.account;
    assert(!a.openPositions||Array.isArray(a.openPositions));
    assert(!a.journal||Array.isArray(a.journal));
    memory.set(key,JSON.stringify({...a,openPositions:a.openPositions||[],journal:a.journal||[],
      cooldownMap:a.cooldownMap||{},sentAlerts:{}}));
  }
  let pending=[], faults=[];
  const ctx=vm.createContext({
    Date:class extends Date {static now(){return clock()} constructor(...args){super(...(args.length?args:[clock()]))}},
    URL,URLSearchParams,AbortController,setTimeout,clearTimeout,setInterval:()=>0,
    addEventListener(){},showToast(){},dispatchEvent(){},CustomEvent:class {},
    localStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
    fetch:async address=>{
      const u=new URL(address);
      if(u.hostname!=='fapi.binance.com'||u.pathname!=='/fapi/v1/klines')return {ok:false};
      const p=Object.fromEntries(u.searchParams);
      try{
        const step={'15m':900000,'1h':3600000,'4h':14400000}[p.interval];
        assert(step&&/^[A-Z0-9]{2,30}USDT$/.test(p.symbol));
        const rows=await read('klines',p);
        assert(Array.isArray(rows)&&rows.length>=45&&+rows.at(-1)[0]===Math.floor(clock()/step)*step);
        assert(rows.every((r,i)=>+r[4]>0&&(!i||+r[0]-rows[i-1][0]===step)));
        return {ok:true,json:async()=>rows};
      }catch(e){faults.push(e.message.startsWith('USD_M')?e.message:'DATA_UNAVAILABLE');return {ok:false}}
    }
  });
  ctx.window=ctx;
  for(const path of legacy.paths){
    let src=source(path);
    if(path==='js/ui/super-ensemble-panel.js')
      src=src.replace('VERSION: VERSION,','dispatchOffline: dispatchToPaperBot, VERSION: VERSION,');
    vm.runInContext(src,ctx,{filename:path,timeout:5000});
  }
  const panel=ctx.EncryptosSuperEnsemble;
  ctx.document={readyState:'loading',addEventListener(){},getElementById(){return null}};
  const paperSrc=source('js/core/paperbot-telegram-live.js')
    .replace('root.EncryptosPaperTelegram = {','root.EncryptosPaperTelegram = { evaluatePositionTick,');
  vm.runInContext(paperSrc,ctx,{timeout:5000});
  const paper=ctx.EncryptosPaperTelegram;
  const account=paper.getState();
  // A ponte manual do navegador não roda. Todas as entradas passam pelas travas automáticas.
  ctx.EncryptosPaperTelegram={openPaperPosition(order,opt){
    assert(opt.manual===false);
    pending.push(structuredClone(order));
  }};
  const state={version:1,revision,reference:legacy.sha,mode:'PAPER_ONLY',tf:'15m',
    cycle:previous?.cycle||0,account,lastBatch:previous?.lastBatch||0};
  function tick(sym,px){
    if(!Number.isFinite(px)||px<=0)return;
    for(const pos of [...account.openPositions]) if(pos.symbol===sym) paper.evaluatePositionTick(pos,px);
  }
  async function cycle(batch,cfg,confirm){
    state.qualified=0;state.count=0;state.cycle++;state.at=clock();state.candidates=[];state.opened=[];state.paused=!enabled(cfg);
    if(!fresh(batch?.ts,clock()))return 'STALE';
    if(batch.ts<=state.lastBatch)return 'UNCHANGED';
    const coins=panel.collectUnified500Map(batch);
    const mat=batch.matrix;
    for(const [k,row] of Object.entries(mat?.rows||{})){
      const c=coins[k.endsWith('USDT')?k:k+'USDT'];
      if(!c||!Array.isArray(row))continue;
      for(const [field,col] of Object.entries({'trades_minute:1m':'trm1','trades_minute:5m':'trm5',
        'trades_minute:30m':'trm30','trades:1D':'trd1d'})){
        const v=row[mat.cols.indexOf(col)];
        if(v!=null)c[field]=Number(v);
      }
    }
    const universe=Object.fromEntries(Object.entries(coins).filter(([s,c])=>
      /^[A-Z0-9]{2,30}USDT$/.test(s)&&c.__panelRank>0&&c.__panelRank<=35).slice(0,35));
    state.count=Object.keys(universe).length;
    state.feedTs=batch.ts;
    if(!state.count)return 'EMPTY';
    state.lastBatch=batch.ts;
    const result=panel.evaluateSuperFunnel(universe,{onlyBinanceAlpha:false});
    state.qualified=result.allQualified.length;
    pending=[];faults=[];
    for(const item of result.top5Seed){
      const before=faults.length;
      const row=await panel.auditCoinAcross3Engines(item,'15m');
      const record={symbol:item.symbol,engine:row.chosenEngine?.id||'',score:item.ensembleScore,
        ready:!!row.readyToEnter,reason:row.reason||'',oi:item.oiEff,hft:item.trMin1};
      state.candidates.push(record);
      if(faults.length>before){record.ready=false;record.reason=faults.at(-1);continue}
      if(row.readyToEnter)panel.dispatchOffline(row,false);
    }
    if(faults.length)return faults[0];
    if(state.paused)return 'PAUSED';
    if(pending.length){
      if(!enabled(await confirm())){state.paused=true;return 'PAUSED'}
      if(!fresh(batch.ts,clock())||clock()-state.at>30000)return 'STALE';
      for(const order of pending){
        const rec=state.candidates.find(c=>c.symbol===order.symbol);
        if(!Number.isFinite(order.oiTrend)){rec.reason='NO_OI';continue}
        const r=paper.openPaperPosition(order,{manual:false,source:'System1 Paper 15m'});
        if(r.ok){rec.positionId=r.position.id;state.opened.push(r.position.id)}
        else rec.reason=r.reason;
      }
    }
    return 'OK';
  }
  return {state,tick,cycle};
}
async function test(){
  const f=fixture(), active={operational:{paused:false}}, paused={paused:true};
  const batch={ts:f.asOfMs,coins:f.coins};
  const spawn=previous=>engine(previous,async(_,p)=>f.klines[p.symbol][p.interval].slice(-p.limit),()=>f.asOfMs);
  const sim=spawn();
  assert.equal(await sim.cycle({...batch,ts:1},active),'STALE');
  const compact=spawn();
  const matrix={cols:['p','trm1'],rows:{TESTBUSDT:[100,900]}};
  assert.equal(await compact.cycle({ts:batch.ts,matrix},paused),'PAUSED');
  assert.equal(compact.state.count,1);
  assert.equal(await spawn().cycle(batch,active,async()=>paused),'PAUSED');
  assert.equal(await spawn().cycle(batch,{}),'PAUSED');
  assert.equal(await sim.cycle(batch,active,async()=>active),'OK');
  assert.equal(sim.state.opened.length,3);
  const copy=spawn(JSON.parse(JSON.stringify(sim.state)));
  assert.equal(await copy.cycle(batch,active),'UNCHANGED');
  for(const pos of [...copy.state.account.openPositions])copy.tick(pos.symbol,pos.target);
  assert.equal(copy.state.account.journal.length,3);
  assert.equal(copy.state.account.openPositions.length,0);
  const unavailable=engine(null,async()=>{throw Error('USD_M_HTTP_451')},()=>f.asOfMs);
  assert.equal(await unavailable.cycle(batch,active),'USD_M_HTTP_451');
  assert.equal(unavailable.state.account.openPositions.length,0);
  console.log('PASS: stale, pause, unknown, 3 opens, restart, duplicate, exits, unavailable');
}
async function live(){
  const end=Date.now()+240*60000;
  let sim, nextScan=0, nextSave=0;
  const config=()=>firebase('telegram_cloud_config');
  while(Date.now()<end){
    try{
      if(!sim)sim=engine(await firebase(namespace),market);
      const {state}=sim;
      if(state.account.openPositions.length){
        const before=state.account.openPositions.length;
        const prices=await Promise.allSettled(state.account.openPositions.map(async pos=>{
          const q=await market('ticker/price',{symbol:pos.symbol});
          assert(q.symbol===pos.symbol&&fresh(q.time,Date.now())&&+q.price>0);
          sim.tick(pos.symbol,+q.price);
        }));
        if(state.account.openPositions.length!==before)nextSave=0;
        state.priceStatus=prices.every(r=>r.status==='fulfilled')?'OK':'DATA_UNAVAILABLE';
      }
      if(Date.now()>=nextScan){
        nextScan=Date.now()+60000;
        const [batch,cfg]=await Promise.all([firebase('standardized_latest'),config()]);
        state.status=await sim.cycle(batch,cfg,config);
        console.log(JSON.stringify({revision,cycle:state.cycle,at:state.at,status:state.status,
          count:state.count,qualified:state.qualified,opened:state.opened,open:state.account.openPositions.length,
          closed:state.account.journal.length,equity:state.account.equity}));
        nextSave=0;
      }
      if(Date.now()>=nextSave){
        state.savedAt=Date.now();
        await firebase(namespace,state);
        nextSave=Date.now()+(state.account.openPositions.length?15000:60000);
      }
    }catch(e){
      console.log('PAPER_WAIT',/^(DB_HTTP|USD_M)/.test(e.message)?e.message:e.name);
      await wait(10000);
    }
    await wait(sim?.state.account.openPositions.length?3000:10000);
  }
  if(sim)await firebase(namespace,sim.state);
}
if(require.main===module){
  assert(['--test','--live'].includes(process.argv[2]));
  (process.argv[2]==='--test'?test():live()).catch(e=>{
    console.error(process.argv[2]==='--test'?e:e.name);process.exitCode=1;
  });
}

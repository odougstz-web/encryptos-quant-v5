'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {applyPanelRegistry,describeAlphaRegistry}=require('../cloud-worker/shared-alpha-registry');
const {ensureAlphaRegistryCached,describePaperIntake}=require('../cloud-worker/telegram-top3-notifier');
const {createRuntime}=require('../cloud-worker/legacy-v14-runtime');
const now=1800000000000,symbol='FIGHTUSDT';
const make=()=>({loaded:false,loading:false,ts:0,source:'init',officialBases:new Set(),perpOnlySyms:new Set(),alphaSubTypeSyms:new Set(),onboardMap:new Map(),maxLevMap:new Map()});
const saved={updatedAt:now-9*86400000,source:'bapi-alpha+fapi',officialBases:['FIGHT'],perpOnlySyms:[symbol],alphaSubTypeSyms:[symbol]};
test('same shared listing loads even if old or exchange REST is unavailable, with explicit age',async()=>{
 const reg=make();let requested=[];
 const deps={registry:reg,now:()=>now,read:async(p,m)=>{requested.push([p,m]);return saved;},fetchImpl:async()=>({ok:false,status:451})},
 r=await ensureAlphaRegistryCached(false,deps);
 assert.equal(r.source,'PANEL_FIREBASE');assert.equal(r.officialBases.has('FIGHT'),true);assert.equal(r.perpOnlySyms.has(symbol),true);
 assert.deepEqual(requested,[['binance_alpha_registry','GET']]);
 await ensureAlphaRegistryCached(false,deps);assert.equal(requested.length,1);
 assert.equal(describeAlphaRegistry(r,now).registryAgeMs,9*86400000);
});
test('unavailable or malformed registry keeps last valid copy; future or older snapshot is not imported',async()=>{
 const reg=make();assert.equal(applyPanelRegistry(reg,saved,now),true);
 assert.equal(applyPanelRegistry(reg,{...saved,updatedAt:now+1},now),false);
 assert.equal(applyPanelRegistry(reg,{...saved,updatedAt:saved.updatedAt-1,officialBases:['OTHER']},now),false);
 let calls=0;await ensureAlphaRegistryCached(true,{registry:reg,now:()=>now+300000,read:async()=>null,fetchImpl:async()=>{calls++;throw Error('must retain shared') }});
 assert.equal(calls,2);assert.equal(reg.lastSharedStatus,'UNAVAILABLE');assert.equal(reg.officialBases.has('FIGHT'),true);
});
test('new complete published listing replaces prior membership; no fabricated alpha or union of obsolete entries',()=>{
 const reg=make();applyPanelRegistry(reg,saved,now);
 assert.equal(applyPanelRegistry(reg,{...saved,updatedAt:now,officialBases:['OTHER'],perpOnlySyms:['OTHERUSDT'],alphaSubTypeSyms:[]},now),true);
 assert.equal(reg.officialBases.has('FIGHT'),false);assert.equal(reg.officialBases.has('OTHER'),true);
});
test('synthetic high-OI FIGHT context passes identical legacy funnel only with shared alpha membership, not a forced entry',()=>{
 const rt=createRuntime({clock:()=>now});
 const coin={price:.03,__panelRank:8,'oi:5m':41000000,'oi_trend:5m':16,'oi_trend:4h':-60,
 'exp:5m':15,'exp:1m':8,'exp_btc:5m':15,'exp_btc:15m':10,'exp_btc:1h':-10,'exp_btc:4h':-10,
 'exp_btc:1D':100,'price_change:1D':6,'lsr:5m':.45,'rsi:5m':72,'rsi:15m':71,'range_level:15m':5,
 'trades_minute:1m':1100,'trades:1D':900000,'trades_second:30m':9};
 const coins={[symbol]:coin}, opts={onlyBinanceAlpha:true,enabledBots:{G8:true}};
 assert.equal(rt.panel.evaluateSuperFunnel(coins,opts).allQualified.length,0);
 const r=make();applyPanelRegistry(r,saved,now);
 const map=x=>Object.fromEntries([...x].map(k=>[k,true]));
 rt.setMarket({registry:{loaded:r.loaded,officialBases:map(r.officialBases),perpOnlySyms:map(r.perpOnlySyms),alphaSubTypeSyms:map(r.alphaSubTypeSyms)}});
 const result=rt.panel.evaluateSuperFunnel(coins,opts);
 assert.equal(result.allQualified[0]?.bucket,'E3_NEW_OPPORTUNITY');
 assert.equal(result.allQualified[0]?.isBinanceAlpha,true);
 // Same old funnel still rejects if the flow is genuinely negative.
 assert.equal(rt.panel.evaluateSuperFunnel({[symbol]:{...coin,'oi_trend:5m':-1,'exp_btc:5m':-2}},opts).allQualified.length,0);
});
test('triage explains exact classifier rejection without changing candidate eligibility',()=>{
 const ft=describePaperIntake({symbols:[symbol],coins:{[symbol]:{__panelRank:8,'trades_minute:1m':1100}},funnel:{allQualified:[],top10:[],top5Seed:[]},opportunities:[],cfg:{onlyBinanceAlpha:true},snapshotAt:now,now,alphaBySymbol:{[symbol]:{isAlpha:false,registrySource:'PANEL_FIREBASE'}}});
 assert.equal(ft.bySymbol[symbol].reason,'fora_cadastro_alpha_super_painel');
 assert.equal(ft.bySymbol[symbol].alpha.registrySource,'PANEL_FIREBASE');
});
test('worker stale listing re-verifies all three native sources; identical-size content is published and replaces membership',async()=>{
 const reg=make(),calls=[],writes=[];
 const {collectVerifiedRegistry,publishVerifiedRegistry}=require('../cloud-worker/shared-alpha-registry');
 const fixture=token=>{
   const spot=Array.from({length:60},(_,i)=>({baseAsset:'SP'+i,quoteAsset:'USDT',status:'TRADING'}));
   const futures=Array.from({length:30},(_,i)=>({symbol:'P'+i+'USDT',contractType:'PERPETUAL',status:'TRADING',quoteAsset:'USDT',onboardDate:now-8*3600000,underlyingSubType:['ALPHA']}));
   const alpha=Array.from({length:30},(_,i)=>({symbol:token+i}));
   return async url=>{
     calls.push(url);
     return {ok:true,json:async()=>url.includes('fapi.')?{symbols:futures}:url.includes('vision')?{symbols:spot}:{data:alpha}};
   };
 };
 const prev=(await collectVerifiedRegistry(fixture('PREV'),now-7*3600000)).pkg;
 assert.ok(prev);
 // Fixture onboard timestamp must be causal for the old snapshot.
 assert.equal(prev.verification,'COMPLETE');
 const candidate=(await collectVerifiedRegistry(fixture('NEXT'),now)).pkg;
 assert.equal(candidate.officialBases.length,prev.officialBases.length);
 const read=async()=>prev,publish=async pkg=>{writes.push(pkg);return {status:'PUBLISHED',pkg};};
 await ensureAlphaRegistryCached(false,{registry:reg,now:()=>now,read,fetchImpl:fixture('NEXT'),publish});
 assert.equal(writes.length,1);assert.ok(reg.officialBases.has('NEXT0'));assert.ok(!reg.officialBases.has('PREV0'));
 assert.equal(describeAlphaRegistry(reg,now).freshness,'FRESH');
 // Etag publish must refresh expired identical snapshot, not depend on count.
 let put=0;
 let receipt=await publishVerifiedRegistry('https://example.test/registry',candidate,async(url,opts)=>{
   if(opts.method==='PUT'){put++;assert.equal(opts.headers['If-Match'],'old-etag');return {ok:true,json:async()=>JSON.parse(opts.body)};}
   return {ok:true,headers:{get:()=> 'old-etag'},json:async()=>prev};
 },now);
 assert.equal(receipt.status,'PUBLISHED');assert.equal(put,1);
});
test('partial exchange response does not fabricate freshness or publish; refresh attempts are throttled even when forced',async()=>{
 const reg=make();let native=0,writes=0;
 const read=async()=>saved,fetchImpl=async()=>{native++;return {ok:false,status:451};},publish=async()=>{writes++;};
 await ensureAlphaRegistryCached(false,{registry:reg,now:()=>now,read,fetchImpl,publish});
 const before=native;
 assert.ok(before>0);assert.equal(writes,0);assert.equal(reg.registryUpdatedAt,saved.updatedAt);
 assert.ok(reg.officialBases.has('FIGHT'));assert.equal(describeAlphaRegistry(reg,now).freshness,'STALE');
 await ensureAlphaRegistryCached(true,{registry:reg,now:()=>now+300000,read,fetchImpl,publish});
 assert.equal(native,before);assert.equal(writes,0);
});
test('real browser Super Painel entry point keeps local classifier policy and publishes verified stale replacement through conditional Firebase',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 let nowBrowser=now,shared=saved,puts=0,native=0;
 class Clock extends Date{static now(){return nowBrowser;}}
 const mem=new Map();
 const future=Array.from({length:30},(_,i)=>({symbol:'P'+i+'USDT',contractType:'PERPETUAL',status:'TRADING',quoteAsset:'USDT',onboardDate:now-1,underlyingSubType:['ALPHA']}));
 const spot=Array.from({length:60},(_,i)=>({baseAsset:'SP'+i,quoteAsset:'USDT',status:'TRADING'}));
 let symbols=Array.from({length:30},(_,i)=>({symbol:'FIRST'+i}));
 const fetchMock=async(url,opts={})=>{
   if(url.includes('telegram_cloud_config'))return {ok:true,json:async()=>({onlyBinanceAlpha:true})};
   if(url.includes('binance_alpha_registry')){
     if(opts.method==='PUT'){puts++;assert.equal(opts.headers['If-Match'],'etag');shared=JSON.parse(opts.body);return {ok:true,json:async()=>shared};}
     return {ok:true,headers:{get:()=> 'etag'},json:async()=>shared};
   }
   native++;
   return {ok:true,json:async()=>url.includes('fapi.')?{symbols:future}:url.includes('vision')?{symbols:spot}:{data:symbols}};
 };
 const ctx=vm.createContext({Date:Clock,console,AbortController,setTimeout,clearTimeout,fetch:fetchMock,
   localStorage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)}});
 for(const rel of ['cloud-worker/shared-alpha-registry.js','js/ui/super-ensemble-panel.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',rel),'utf8'),ctx);
 const panel=ctx.EncryptosSuperEnsemble;
 await panel.ensureBinanceAlphaRegistryLoaded(false);
 assert.equal(puts,1);assert.equal(panel.getState().alphaRegistry.freshness,'FRESH');
 assert.ok(panel.getState().alphaRegistry.officialBases.FIRST0);assert.ok(!panel.getState().alphaRegistry.officialBases.FIGHT);
 assert.ok(panel.classifyBinanceAlphaCoin('FIRST0USDT',41000000,{}).isAlpha);
 assert.ok(!panel.classifyBinanceAlphaCoin('BTCUSDT',41000000,{}).isAlpha);
 // Verified ETag update at TTL with same official count; no old union.
 nowBrowser+=7*3600000;symbols=Array.from({length:30},(_,i)=>({symbol:'SECOND'+i}));
 await panel.ensureBinanceAlphaRegistryLoaded(false);
 assert.equal(puts,2);assert.ok(panel.getState().alphaRegistry.officialBases.SECOND0);
 assert.ok(!panel.getState().alphaRegistry.officialBases.FIRST0);assert.equal(native,6);
});
test('ETag conflict cannot overwrite newer shared data; no blind retry',async()=>{
 const {publishVerifiedRegistry}=require('../cloud-worker/shared-alpha-registry');
 const pkg={...saved,schema:'encryptos.alpha-registry.v2',verification:'COMPLETE',updatedAt:now,
  sourceCounts:{futures:100,spot:100,alpha:100,onboard:0,membership:{officialBases:1,perpOnlySyms:1,alphaSubTypeSyms:1}}};
 let called=0;
 const receipt=await publishVerifiedRegistry('https://example.test/registry',pkg,async(url,opts)=>{
  called++;
  if(opts.method==='PUT')return {ok:false,status:412};
  return {ok:true,headers:{get:()=> 'etag'},json:async()=>saved};
 },now);
 assert.equal(receipt.status,'CONCURRENT_UPDATE');assert.equal(called,2);
});
test('cold-start original FAPI fallback remains local unverified, preserves previous classification policy, never publishes',async()=>{
 const reg=make();let writes=0;
 const spot=Array.from({length:25},(_,i)=>({symbol:'SP'+i+'USDT',status:'TRADING',quoteAsset:'USDT'}));
 // Old worker uses >20 USDT spot pairs and subtype ALPHA|MEME|SEED|NEW;
 // the browser canonical publication uses >50 USDT/USDC and legacy exclusions.
 const futures=[
  {symbol:'SP0USDT',contractType:'PERPETUAL',status:'TRADING',onboardDate:now-20},
  {symbol:'FIGHTUSDT',contractType:'PERPETUAL',status:'TRADING',underlyingSubType:['MEME'],onboardDate:now-20},
  {symbol:'PREONLYUSDT',contractType:'PERPETUAL',status:'TRADING',underlyingSubType:['PRE'],onboardDate:now-20}
 ];
 const fetchImpl=async url=>({ok:true,json:async()=>({symbols:url.includes('fapi.')?futures:spot})});
 const deps={registry:reg,now:()=>now,read:async()=>null,fetchImpl,publish:async()=>{writes++;}};
 await ensureAlphaRegistryCached(false,deps);
 assert.equal(reg.source,'FAPI_VISION_FALLBACK');assert.equal(reg.registryUpdatedAt,undefined);
 assert.equal(describeAlphaRegistry(reg,now).freshness,'UNVERIFIED');
 assert.equal(reg.perpOnlySyms.has('FIGHTUSDT'),true);assert.equal(reg.perpOnlySyms.has('SP0USDT'),false);
 assert.equal(reg.alphaSubTypeSyms.has('FIGHTUSDT'),true);assert.equal(reg.alphaSubTypeSyms.has('PREONLYUSDT'),false);
 assert.equal(writes,0);
 // When a known shared list arrives, it replaces local fallback.
 await ensureAlphaRegistryCached(true,{...deps,now:()=>now+300000,read:async()=>saved});
 assert.equal(reg.source,'PANEL_FIREBASE');assert.equal(reg.registryUpdatedAt,saved.updatedAt);
 assert.equal(reg.perpOnlySyms.has('PREONLYUSDT'),false);assert.equal(writes,0);
});

test('legacy production quote-only sentinel cannot erase the known Alpha registry on blocked REST',async()=>{
 const reg=make(),legacy={...saved,perpOnlySyms:[symbol,'USDT'],alphaSubTypeSyms:['USDT',symbol]};
 let writes=0;
 await ensureAlphaRegistryCached(false,{registry:reg,now:()=>now,read:async()=>legacy,
   fetchImpl:async()=>({ok:false,status:451}),publish:async()=>{writes++;}});
 assert.equal(writes,0);assert.equal(reg.loaded,true);assert.equal(reg.registryUpdatedAt,saved.updatedAt);
 assert.deepEqual([...reg.perpOnlySyms],[symbol]);assert.deepEqual([...reg.alphaSubTypeSyms],[symbol]);
 assert.equal(describeAlphaRegistry(reg,now).freshness,'STALE');
 assert.equal(describeAlphaRegistry(reg,now).verified,false);
 const {parsePanelRegistry}=require('../cloud-worker/shared-alpha-registry');
 const v2={...legacy,schema:'encryptos.alpha-registry.v2',verification:'COMPLETE',sourceCounts:{futures:100,spot:100,alpha:100,onboard:0,
   membership:{officialBases:1,perpOnlySyms:2,alphaSubTypeSyms:2}}};
 assert.equal(parsePanelRegistry(v2,now),null);
 assert.equal(parsePanelRegistry({...legacy,perpOnlySyms:[symbol,'BAD/USDT']},now),null);
});

test('verified exchangeInfo excludes coherent Unicode instruments outside the ASCII execution universe, not the entire registry',async()=>{
 const {collectVerifiedRegistry}=require('../cloud-worker/shared-alpha-registry');
 const spot=Array.from({length:60},(_,i)=>({baseAsset:'SP'+i,quoteAsset:'USDT',status:'TRADING'}));
 const futures=Array.from({length:30},(_,i)=>({symbol:'P'+i+'USDT',baseAsset:'P'+i,contractType:'PERPETUAL',status:'TRADING',quoteAsset:'USDT',onboardDate:now-1000}));
 const unicode={symbol:'币安人生USDT',baseAsset:'币安人生',contractType:'PERPETUAL',status:'TRADING',quoteAsset:'USDT',onboardDate:now-1000};
 const alpha=Array.from({length:30},(_,i)=>({symbol:'A'+i}));
 const get=rows=>async url=>({ok:true,json:async()=>url.includes('fapi.')?{symbols:rows}:url.includes('vision')?{symbols:spot}:{data:alpha}});
 const valid=await collectVerifiedRegistry(get([...futures,unicode]),now);
 assert.equal(valid.pkg.sourceCounts.futures,30);
 assert.equal(valid.pkg.sourceCounts.unsupportedFutures,1);
 assert.ok(valid.pkg.officialBases.length>20);
 assert.ok(!valid.pkg.perpOnlySyms.includes(unicode.symbol));
 const malformed=await collectVerifiedRegistry(get([...futures,{...unicode,symbol:'WRONG!USDT'}]),now);
 assert.equal(malformed.failure,'FUTURES_SYMBOL_INVALID');
});

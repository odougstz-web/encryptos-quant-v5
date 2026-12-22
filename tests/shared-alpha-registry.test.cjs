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
 const deps={registry:reg,now:()=>now,read:async(p,m)=>{requested.push([p,m]);return saved;},fetchImpl:async()=>{throw Error('must not need exchangeInfo')}},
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
 assert.equal(calls,0);assert.equal(reg.lastSharedStatus,'UNAVAILABLE');assert.equal(reg.officialBases.has('FIGHT'),true);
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

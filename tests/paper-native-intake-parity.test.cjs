'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createRuntime}=require('../cloud-worker/legacy-v14-runtime.js');
const {unpackStandardizedCoins}=require('../cloud-worker/telegram-top3-notifier.js');
const plain=obj=>JSON.parse(JSON.stringify(obj));
const noMeta=({__entryTrends,__surfContext,__paperInputs,...coin})=>plain(coin);
test('Cloud uses original Paper normalization with native rank, session and direct precision',()=>{
 const ts=1797900000000;
 const batch={ts,coins:{
   ZZZUSDT:{__panelRank:1,price:100,'range_level:5m':0,'rsi:5m':50.743,'exp:1m':null,'exp:5m':null,'trades_minute:1m':1000},
   AAAUSDT:{__panelRank:3,price:20,'lsr:5m':0.64,'trades_minute:1m':900,__session:{hEb:12,pkEb:9,hOi:10,hRng:4,hHft:3,cooled:true}},
 },matrix:{cols:['p','rng5','rsi5','e1','e5','lsr5','hEb','pkEb','hOi','hRng','hHft','cool'],rows:{
 AAAUSDT:[21,4,60,4,8,1.23,60,12,14,15,8,0],ZZZUSDT:[99,5,51,2,3,1,61,20,15,4,2,1]
 }}};
 const expected=createRuntime().panel.collectUnified500Map(batch);
 const got=unpackStandardizedCoins(batch);
 assert.deepEqual(Object.keys(got),Object.keys(expected));
 for(const symbol of Object.keys(got))assert.deepEqual(noMeta(got[symbol]),plain(expected[symbol]));
 assert.equal(got.ZZZUSDT.__panelRank,1);
 assert.equal(got.ZZZUSDT['range_level:5m'],0);
 assert.equal(got.ZZZUSDT['rsi:5m'],50.743);
 assert.equal(got.ZZZUSDT['exp:5m'],null);
 assert.equal(got.ZZZUSDT.__session.hEb,61);
 assert.equal(got.AAAUSDT.__session.hEb,12);
 assert.equal(got.AAAUSDT['lsr:5m'],0.64);
 assert.equal(got.AAAUSDT['trades_minute:1m'],900);
 assert.equal(got.AAAUSDT['range_level:5m'],4);
});
test('direct-only snapshot uses native rank and does not synthesize activity or EXP',()=>{
 const coin={__panelRank:35,price:2,'trades_second:1m':15,'exp:5m':null,'exp:1m':null};
 const got=unpackStandardizedCoins({ts:1797900000000,coins:{ZZZUSDT:coin}});
 assert.deepEqual(noMeta(got.ZZZUSDT),coin);
 assert.equal(got.ZZZUSDT['trades_minute:1m'],undefined);
});

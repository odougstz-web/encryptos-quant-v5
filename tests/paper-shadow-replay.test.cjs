'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {replayPaperShadow}=require('../tools/replay-paper-shadow.cjs');

test('replay is deterministic, offline, and ignores spoofed structural approval',()=>{
  const observation=Object.freeze({symbol:'TESTUSDT',side:'LONG',entryTf:'5m',strategy:'E3',asOfSec:18000,entryCandles:Object.freeze([]),macro15m:Object.freeze([]),baseline:{status:'PASS'}});
  const input=Object.freeze({schemaVersion:1,entries:Object.freeze([observation]),runners:Object.freeze([Object.freeze({})])});
  const result=replayPaperShadow(input);
  assert.deepEqual(result,replayPaperShadow(input));
  assert.equal(result.mode,'OFFLINE_SHADOW_ONLY');
  assert.equal(result.executionEnabled,false);
  assert.equal(result.entries[0].baseline.status,'INSUFFICIENT_DATA');
  assert.notEqual(result.runners[0].shadow.status,'PROPOSED');
  assert.equal(observation.baseline.status,'PASS');
});

test('the CLI emits the same report as the API, without worker imports or files written beside input',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paper-shadow-fixture-'));
  try{
    const file=path.join(dir,'replay.json');
    const input={schemaVersion:1,entries:[],runners:[]};
    fs.writeFileSync(file,JSON.stringify(input));
    const std=execFileSync(process.execPath,[path.resolve(__dirname,'../tools/replay-paper-shadow.cjs'),file],{cwd:dir,encoding:'utf8'});
    assert.deepEqual(JSON.parse(std),JSON.parse(JSON.stringify(replayPaperShadow(input))));
    assert.deepEqual(fs.readdirSync(dir),['replay.json']);
  }finally{fs.rmSync(dir,{force:true,recursive:true});}
});

test('invalid payload reports an error instead of producing a partial verdict',()=>{
  for(const x of [null,[],{}, {schemaVersion:2}, {schemaVersion:1,entries:'invalid'}, {schemaVersion:1,runners:[null]}]) assert.throws(()=>replayPaperShadow(x));
});

test('a valid one-character symbol is not rejected in the experiment; original rule is kept as-is',()=>{
  const row={symbol:'OUSDT',side:'LONG',entryTf:'15m',strategy:'E3',asOfSec:18000};
  const out=replayPaperShadow({schemaVersion:1,entries:[row]}).entries[0];
  assert.equal(out.baseline.reason,'SEM_JANELA_DE_ENTRADA');
  assert.equal(out.shadow.reason,'USD_M_SNAPSHOT_IDENTITY_OR_TIME_MISSING');
});

test('the report accepts a runner proposal only for reconciled receipts and keeps it separate from E gates',()=>{
  const asOfSec=18000;
  const position={symbol:'TESTUSDT',status:'OPEN',side:'LONG',entry:100,stop:103,qtyInitial:10,qtyOpen:5,
    beLocked:true,partialStage:2,partials:[{type:'LIQ1',qty:2.5,confirmedAtSec:16000},{type:'LIQ2',qty:2.5,confirmedAtSec:17000}]};
  const candle=(time,low,close)=>({symbol:position.symbol,tf:'15m',marketSource:'BINANCE_USDM',closed:true,
    time,closeTimeMs:(time+900)*1000-1,open:low+1,high:close+1,low,close});
  const candles=[candle(16200,105,110),candle(17100,106,112)];
  const result=replayPaperShadow({schemaVersion:1,runners:[{position,candles,asOfSec},{position:{...position,partials:[]},candles,asOfSec}]});
  assert.equal(result.runners[0].shadow.candidateStop,105);
  assert.equal(result.runners[0].shadow.effectiveFromSec,18000);
  assert.equal(result.runners[1].shadow.reason,'LIQ2_RECEIPTS_NOT_VERIFIED');
  assert.equal(position.stop,103);
  assert.equal(result.executionEnabled,false);
});

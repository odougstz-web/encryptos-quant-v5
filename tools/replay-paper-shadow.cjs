'use strict';

// Offline laboratory. Only read local replay input and write a report to stdout.
// Do not connect this tool to a position store, trading worker or live configuration.
const {readFileSync}=require('node:fs');
const {buildPaperTriggerEvidence}=require('../js/strategy/shared-e123-decision.js');
const {evaluateEntryShadow}=require('../js/strategy/paper-entry-shadow.js');
const {assessRunnerTrail}=require('../js/strategy/paper-runner-shadow.js');

const STEPS={ '5m':300, '15m':900 };
const MAX_OBSERVATIONS=25000;

function collection(input,key){
  if(input[key]===undefined)return [];
  if(!Array.isArray(input[key])||input[key].some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw new TypeError(`${key} precisa ser uma lista de observações`);
  return input[key];
}

function replayPaperShadow(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||input.schemaVersion!==1)throw new TypeError('Esperado um objeto com schemaVersion: 1');
  const entryRows=collection(input,'entries'), runnerRows=collection(input,'runners');
  if(entryRows.length+runnerRows.length>MAX_OBSERVATIONS)throw new RangeError('Limite de observações excedido; divida por janela');
  const totals={entries:Object.create(null),runners:Object.create(null),baseline:Object.create(null)};
  const count=(key,status)=>{totals[key][status]=(totals[key][status]||0)+1;};
  const entries=entryRows.map((row,index)=>{
    const step=STEPS[row.entryTf];
    const end=step&&Number.isSafeInteger(row.asOfSec)?Math.floor(row.asOfSec/step)*step:null;
    const envelope=row.entryCandles;
    const baselineBars=envelope?.source==='BINANCE_USDM'&&envelope.symbol===row.symbol&&envelope.tf===row.entryTf&&
      Number.isSafeInteger(envelope.observedAtSec)&&envelope.observedAtSec<=row.asOfSec&&
      envelope.completeThroughSec===end&&envelope.completeThroughSec<=envelope.observedAtSec&&Array.isArray(envelope.candles)
      ? envelope.candles.filter(b=>b?.closeSec===b?.time+step&&b.closeSec<=envelope.observedAtSec&&
        (b.symbol===undefined||b.symbol===row.symbol)&&(b.tf===undefined||b.tf===row.entryTf)&&
        (b.marketSource===undefined||b.marketSource===envelope.source)).map(b=>({...b,marketSource:envelope.source,marketSymbol:envelope.symbol,marketTf:envelope.tf}))
      : [];
    const proof=buildPaperTriggerEvidence({
      candles:baselineBars,symbol:row.symbol,tf:row.entryTf,side:row.side,asOfSec:row.asOfSec,
      triggerOpenSec:end===null?null:end-step
    });
    const baseline={status:proof.status,setup:proof.setup??null,reason:proof.reason??null,triggerCloseSec:proof.triggerCloseSec??null};
    // The reference proof is geometry only. A scope-bound operational verdict is separate and optional.
    const shadow=evaluateEntryShadow(row);
    count('entries',shadow.status);
    count('baseline',baseline.status);
    return {index,symbol:row.symbol??null,side:row.side??null,entryTf:row.entryTf??null,requestedSetup:row.strategy??null,asOfSec:row.asOfSec??null,baseline,shadow};
  });
  const runners=runnerRows.map((row,index)=>{
    const shadow=assessRunnerTrail(row);
    count('runners',shadow.status);
    return {index,symbol:row.position?.symbol??null,side:row.position?.side??null,asOfSec:row.asOfSec??null,shadow};
  });
  return {schemaVersion:1,mode:'OFFLINE_SHADOW_ONLY',executionEnabled:false,totals,entries,runners};
}

if(require.main===module){
  try{
    const args=process.argv.slice(2);
    if(args.length!==1||args[0].startsWith('-'))throw new TypeError('Uso: node tools/replay-paper-shadow.cjs entrada.json');
    const report=replayPaperShadow(JSON.parse(readFileSync(args[0],'utf8')));
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
  } catch(error){
    process.stderr.write('Replay rejeitado: '+String(error.message)+'\n');
    process.exitCode=1;
  }
}

module.exports={replayPaperShadow};

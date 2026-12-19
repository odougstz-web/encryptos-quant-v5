'use strict';

const {evaluateEntryShadow}=require('./paper-entry-shadow.js');
const STEP={'5m':300,'15m':900};
const SRC='BINANCE_USDM';

function toClosedBar(row,symbol,tf,asOfSec){
  const step=STEP[tf];
  if(!step||row?.marketSource!==SRC||row.marketSymbol!==symbol||row.marketTf!==tf||
     !Number.isSafeInteger(row.time)||row.time%step!==0||
     !Number.isSafeInteger(row.marketObservedAtMs)||row.marketObservedAtMs>(asOfSec+1)*1000-1||
     row.marketCloseTimeMs!==(row.time+step)*1000-1||row.marketObservedAtMs<=row.marketCloseTimeMs||
     row.time+step>asOfSec||
     ![row.open,row.high,row.low,row.close].every(v=>Number.isFinite(v)&&v>0)||
     row.low>Math.min(row.open,row.close)||row.high<Math.max(row.open,row.close))return null;
  return {time:row.time,closeSec:row.time+step,open:row.open,high:row.high,low:row.low,close:row.close,
    observedAtSec:Math.floor(row.marketObservedAtMs/1000)};
}

function normalize(bars,symbol,tf,asOfSec){
  const byTime=new Map(), dup=new Set();
  for(const raw of Array.isArray(bars)?bars.slice(-390):[]){
    const b=toClosedBar(raw,symbol,tf,asOfSec);
    if(!b)continue;
    if(byTime.has(b.time))dup.add(b.time);
    else byTime.set(b.time,b);
  }
  return Array.from(byTime.values()).filter(b=>!dup.has(b.time)).sort((a,b)=>a.time-b.time);
}

function fold15m(closed5m){
  const map=new Map(closed5m.map(b=>[b.time,b]));
  return closed5m.filter(b=>b.time%900===0).flatMap(first=>{
    const two=map.get(first.time+300),three=map.get(first.time+600);
    if(!two||!three)return [];
    return [{time:first.time,closeSec:three.closeSec,open:first.open,high:Math.max(first.high,two.high,three.high),
      low:Math.min(first.low,two.low,three.low),close:three.close,
      observedAtSec:Math.max(first.observedAtSec,two.observedAtSec,three.observedAtSec)}];
  });
}

function snapshot(closed,symbol,tf){
  const candles=closed.slice(-38);
  if(!candles.length)return null;
  return {source:SRC,symbol,tf,observedAtSec:Math.max(...candles.map(b=>b.observedAtSec)),
    completeThroughSec:candles.at(-1).closeSec,candles};
}

const vote=v=>v===true?'PASS':v===false?'REJECT':'UNKNOWN';
const clip=x=>typeof x==='string'?x.slice(0,160):null;

// Read-only callback after operational gates. Never fetch, mutate, or translate
// a shadow result into a qualification. Current-plan gates are not recomputed
// for an alternate box/stop; the receipt keeps them in a separate namespace.
function observePaperEntryComparison({symbol,side,tf,asOfSec,candles,native15m,baseline,checks={}}={}){
  if(!STEP[tf]||!['LONG','SHORT'].includes(side)||typeof symbol!=='string'||!Number.isSafeInteger(asOfSec))return null;
  const triggerCloseSec=Math.floor(asOfSec/STEP[tf])*STEP[tf];
  const rows=normalize(candles,symbol,tf,asOfSec);
  const q15=normalize(tf==='15m'?candles:native15m,symbol,'15m',asOfSec);
  const expectedMacro=Math.floor(asOfSec/900)*900;
  const hasFullMacro=q15.slice(-36).length===36&&q15.slice(-36).every((b,i)=>b.time===expectedMacro-(36-i)*900);
  const macro=tf==='5m'&&!hasFullMacro?fold15m(rows):q15;
  const macroSource=macro.length?(tf==='5m'&&!hasFullMacro?'USD_M_FOLDED_5M':'USD_M_NATIVE_15M'):null;
  const sameBar=baseline?.triggerCloseSec===triggerCloseSec&&
    ['E1','E2','E3'].includes(baseline.strategy)&&['APPROVED','VETOED'].includes(baseline.verdict);
  const marketAlignment=rows.at(-1)?.closeSec===triggerCloseSec?'CLOSED_USDM_MATCH':'USD_M_CANDLE_NOT_OBSERVED';
  const current=sameBar?{strategy:baseline.strategy,verdict:baseline.verdict,firstVeto:clip(baseline.firstVeto),
    operationalScope:'CURRENT_PLAN_ONLY',gates:{
      phase:vote(checks.phase),flow:vote(checks.flow),risk:vote(checks.risk),corridor:vote(checks.corridor),
      macro:vote(checks.macro),eligibility:vote(checks.eligibility)},structureStatus:clip(baseline.structureStatus),
      structureReason:clip(baseline.structureReason)}
    : {verdict:'UNMATCHED',reason:'SEM_DECISAO_E_JANELA_DA_MESMA_VELA'};
  const e=snapshot(rows,symbol,tf), m=snapshot(macro,symbol,'15m');
  const alternatives=['E2','E3'].map(strategy=>{
    const scope={symbol,side,strategy,entryTf:tf,triggerCloseSec,observedAtSec:asOfSec};
    const reference=sameBar&&strategy===baseline.strategy?{...scope,verdict:baseline.verdict,reason:current.firstVeto}:undefined;
    // A measured, identical phase clock is shared evidence. Taker context,
    // corridor and stop depend on the proposed plan and stay unknown here.
    const guards=sameBar&&marketAlignment==='CLOSED_USDM_MATCH'&&typeof checks.sharedPhase==='boolean'?{...scope,phase:checks.sharedPhase}:undefined;
    const x=evaluateEntryShadow({...scope,asOfSec,entryCandles:e,macro15m:m,baseline:reference,guards});
    return {strategy,status:x.status,reason:x.reason,structure:x.structure?.state??'PENDING',
      structureReason:x.structure?.reason??null,boxId:x.structure?.proof?.boxId??null,
      anchorCloseSec:x.structure?.proof?.anchorEndSec??null,guards:x.guardStates??null};
  });
  const recent=Array.isArray(candles)?candles.slice(-32):[];
  const marketWindow={closedUsdMBars:rows.filter(b=>b.time>=triggerCloseSec-32*STEP[tf]).length,
    otherExchangeBars:recent.filter(b=>b && b.marketSource!==SRC).length};
  return {version:1,mode:'SHADOW_ONLY',identity:{symbol,side,tf,triggerCloseSec},
    marketAlignment,marketWindow,macroSource,current,alternatives};
}

module.exports=Object.freeze({observePaperEntryComparison});

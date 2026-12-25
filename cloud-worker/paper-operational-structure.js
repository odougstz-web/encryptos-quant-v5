'use strict';
// Shadow only: same geometry used by Desk / Chart display. Do not change
// candidate selection, legacy strategy approval, stops, or the Ledger.
const {compute,STEP}=require('../js/market/operational-trendlines');
const {confirmed}=require('./paper-agent-context');
const {closedSurfStructure}=require('./paper-structural-surf');
const ALLOWED=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS','BINANCE_USDM_FINAL_1M_AGGREGATE','BINANCE_USDM_FINAL_5M_AGGREGATE','BINANCE_USDM_FINAL_15M_AGGREGATE','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE','BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE']);
const pos=x=>Number.isFinite(x)&&x>0;
function lineAt(line,sec){
 if(!line||!(line.t2>line.t1))return null;
 const p=line.p1+(line.p2-line.p1)/(line.t2-line.t1)*(sec-line.t1);
 return pos(p)?p:null;
}
function compact(line,now,tf){
 if(!line)return null;
 return {id:line.id,pivots:[{at:line.t1*1000,price:line.p1},{at:line.t2*1000,price:line.p2}],touches:line.touches,
  spanBars:line.spanBars,projected:lineAt(line,Math.floor(now/(STEP[tf]*1000))*STEP[tf]),breakMs:line.broken?1000*(line.breakTime+STEP[tf]):null,breakPrice:line.broken?line.breakLinePrice:null};
}
function frame({stream,symbol,tf,now,price,one}){
 let rows=confirmed(stream?.closedWindow?.(symbol,tf,159,now)||[],symbol,tf,now,ALLOWED);
 let repairedFrom5m=0;
 if(tf==='15m'&&rows.length<64){
   // Reuse exact, final same-contract 5m bars already present in memory.
   // Fill 15m holes only from three aligned closes; no fresh network read.
   const native=stream?.availableClosedBars?.(symbol,'15m',64,now)||rows;
   const five=stream?.availableClosedBars?.(symbol,'5m',144,now)||stream?.closedWindow?.(symbol,'5m',144,now)||[];
   const repaired=confirmed(closedSurfStructure(native,five,symbol,now),symbol,tf,now,ALLOWED);
   if(repaired.length>rows.length){rows=repaired;repairedFrom5m=rows.filter(b=>b.marketTransport==='BINANCE_USDM_FINAL_5M_AGGREGATE').length;}
 }
 const pack=compute(rows,tf,Math.floor(now/1000));
 if(!pack)return {state:'UNAVAILABLE',samples:rows.length};
 const active=compact(pack.activeLtb,now,tf),primary=compact(pack.ltb,now,tf),support=compact(pack.lta,now,tf);
 // For a line that exists in the already-closed 5m/15m history, measure
 // the newest final 1m close at its own time. Never call a live wick accepted.
 const last=one.at(-1), prior=one.at(-2);
 const line=pack.activeLtb;
 const current=active?.projected;
 const atLast=last&&lineAt(line,last.marketOpenTimeMs/1000),atPrior=prior&&lineAt(line,prior.marketOpenTimeMs/1000);
 const frozen=last&&compute(rows,tf,last.marketOpenTimeMs/1000);
 const causal=!!(line&&last&&frozen?.activeLtb?.id===line.id&&line.t2+STEP[tf]*2<=last.marketOpenTimeMs/1000&&atLast>0&&atPrior>0);
 const crossed=causal&&prior.close<=atPrior&&last.close>atLast&&price>=current;
 const accepted=causal&&last.close>atLast&&price>=current;
 const blocked=active&&current>0&&price<current&&pack.lastClose<pack.activeLtb.currentLinePrice;
 return {samples:pack.samples,repairedFrom5m,closedAt:pack.closedAt*1000,lastClose:pack.lastClose,primary,active,support,
  state:crossed?'FRESH_MICRO_CROSS':accepted?'MICRO_ABOVE_LINE':blocked?'BELOW_ACTIVE_LINE':primary?.breakMs?'RECENT_BREAK_DISPLAYED':active?'ACTIVE_LINE_WATCH':'NO_ACTIVE_LINE'};
}
function observeOperationalStructure({stream,symbol,now,price,setup,audit}){
 if(!Number.isSafeInteger(now)||!pos(price)||typeof symbol!=='string')return null;
 const one=confirmed(stream?.closedWindow?.(symbol,'1m',159,now)||[],symbol,'1m',now,ALLOWED);
 const frames=Object.fromEntries(['1m','5m','15m','1h','4h'].map(tf=>[tf,frame({stream,symbol,tf,now,price,one})]));
 const local=['15m','5m'].find(tf=>frames[tf].state==='BELOW_ACTIVE_LINE'&&frames[tf].active?.touches>=3);
 const structure=audit?.contextV1?.asOfMs===now?audit.contextV1.structure:null;
 const micro=audit?.microGate?.at===now?audit.microGate:null;
 const wave=audit?.waveLifecycle?.asOfMs===now?audit.waveLifecycle:null;
 const wx=audit?.wyckoffContext;
 // Wyckoff output is read causally from final candles in the notifier; no
 // later confirmation or stale unrelated episode can become a fact here.
 const observedWyckoff={};
 for(const tf of ['5m','15m']){
   const e=wx?.frames?.[tf]?.last;
   if(wx?.observedAt===now&&wx.frames[tf]?.status==='CLOSED_USDM'&&e&&Number.isFinite(e.at)&&e.at<=now&&now-e.at<=3*3600000)observedWyckoff[tf]=e.type;
 }
 const upperRejected=Object.values(observedWyckoff).includes('UTAD');
 const priorStrength=Object.values(observedWyckoff).includes('SOS');
 const repeat=audit?.reentryEpisodeShadow?.asOfMs===now&&audit.reentryEpisodeShadow.priorReason==='STOP LOSS';
 const noAccept=micro?.box?.state==='NO_CROSS'&&['DEVOLVEU_TESTE_1M','SEM_CONFIRMACAO_1M'].includes(micro?.micro?.state);
 const lsr=wave?.lsrTrend5m??null;
 const waitCandidate=['E2','E3'].includes(setup)&&local&&upperRejected&&lsr==='UP'&&noAccept&&
   (structure?.['1m']==='INVALIDATION'||structure?.['1m']==='FALSE_BREAK'||repeat);
 const freshAfterStop=setup==='E3'&&repeat&&upperRejected&&lsr==='UP'&&noAccept&&frames['5m'].state==='FRESH_MICRO_CROSS';
 const state=waitCandidate?'WAIT_DOMINANT_LINE_SHADOW':freshAfterStop?'FRESH_BREAK_AFTER_STOP_WATCH':priorStrength&&lsr==='DOWN'?'SOS_PULLBACK_CONTEXT':
  local?'DOMINANT_RESISTANCE_WATCH':frames['5m'].state==='FRESH_MICRO_CROSS'?'FRESH_OPERATIONAL_BREAK':
  frames['5m'].state==='UNAVAILABLE'?'DATA_UNAVAILABLE':'NO_PROVEN_DOMINANT_CONFLICT';
 return {version:1,mode:'SHADOW_ONLY',symbol,asOfMs:now,setup,state,frames,dominantTf:local??null,
   observedWyckoff,lsr,priorStrength,upperRejected,repeat:!!repeat,microState:micro?.micro?.state??null,
   macroCycle:audit?.macroCycle?.state??null,legacyProof:audit?.legacyReceipt?.ltbProof||audit?.legacyReceipt?.ltbContextProof||null};
}
module.exports={observeOperationalStructure,frame,lineAt};

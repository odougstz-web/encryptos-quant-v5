'use strict';
// A qualified setup may be armed rather than executed against proven local
// resistance. No generic minimum phase, EMA direction or LSR requirement.
const {confirmed,breakout,microAcceptance}=require('./paper-agent-context');
const {projectTimelineContext}=require('./timeline-context-fusion');
const {readLocalInvalidation}=require('./paper-ltb-validity');
const {newDefendedBase}=require('./paper-entry-trap');
function readMicroGate({symbol,now,price,setup,phase,stream,entryRows,entryTf,timelineContext,independent=false,local}){
 const one=confirmed(stream?.closedWindow?.(symbol,'1m',240,now)||[],symbol,'1m',now);
 const five=confirmed(entryTf==='5m'?entryRows:stream?.closedWindow?.(symbol,'5m',240,now)||[],symbol,'5m',now);
 local ||=readLocalInvalidation({symbol,now,price,stream,entryRows,entryTf});
 const box=breakout(one,five);
 const prior5Ceil=five.length>=13?Math.max(...five.slice(-13,-1).map(b=>b.high)):null;
 const resistance=local.obstruction?.find(x=>x.tf==='1m')||null;
 const micro=microAcceptance(one,price,box.state==='ABOVE'?box.ceiling:null);
 const ema=projectTimelineContext(timelineContext,null,now).frames['1m'];
 const phaseValue=typeof phase==='number'?'F'+phase:phase;
 const metadata={version:1,at:now,setup,phase:phaseValue,box,micro,prior5Ceil,resistance,ema:ema.liveEma,emaStatus:ema.liveStatus,independent:!!independent};
 if(setup==='E2'){
   // Only real observed opposing micro resistance or an upper sweep that
   // closes BELOW the preceding 15m low; not mere wick/EMA weakness.
   if(resistance)return {...metadata,state:'E2_AGUARDA_RESISTENCIA_1M',defer:true,reason:'PAPER_E2_AGUARDA_ROMPIMENTO_LTB_1M'};
   const quarter=confirmed(entryTf==='15m'?entryRows:stream?.closedWindow?.(symbol,'15m',40,now)||[],symbol,'15m',now);
   for(let i=quarter.length-1;i>=Math.max(19,quarter.length-3);i--){
     const bar=quarter[i], previous=quarter[i-1], ceiling=Math.max(...quarter.slice(i-19,i-1).map(b=>b.high));
     if(!(bar.high>ceiling&&bar.close<ceiling&&bar.close<previous.low))continue;
     if(quarter.slice(i+1).some(b=>b.close>=previous.low))break;
     const failedAt=bar.marketCloseTimeMs+1;
     const base=newDefendedBase(one,price,failedAt);
     // Local reset is not enough here: the old lower boundary must also be
     // accepted (or defended retest above it). No 15m extra wait.
     const accepted=base&&base.defendedLow>=previous.low&&one.at(-1)?.close>=previous.low&&price>=previous.low;
     if(!accepted)return {...metadata,state:'E2_SWEEP_15M_SEM_RETESTE',defer:true,reason:'PAPER_E2_AGUARDA_RETESTE_SWEEP_15M',failedAt,level:previous.low};
     break;
   }
 }
 if(independent)return {...metadata,state:'INDEPENDENT_ACCEPTANCE',defer:false};
 if(setup==='E1'&&prior5Ceil>0&&price<prior5Ceil&&resistance)
  return {...metadata,state:'IGNICAO_ARMADA',defer:true,reason:'PAPER_E1_AGUARDA_ACEITACAO_1M'};
 if(setup==='E3'&&phaseValue==='F2'&&ema.liveStatus==='OBSERVED'&&ema.liveEma==='NEUTRAL'&&box.state==='NO_CROSS'&&
   (['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.state)||micro.state==='WARMUP'&&resistance))
  return {...metadata,state:'RETOMADA_ARMADA',defer:true,reason:'PAPER_E3_AGUARDA_ACEITACAO_1M'};
 return {...metadata,state:micro.state==='WARMUP'?'UNAVAILABLE':'NO_PROVEN_OBSTRUCTION',defer:false};
}
module.exports={readMicroGate};

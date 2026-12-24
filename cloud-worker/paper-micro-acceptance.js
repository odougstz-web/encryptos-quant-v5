'use strict';
// A qualified setup may be armed rather than executed against proven local
// resistance. No generic minimum phase, EMA direction or LSR requirement.
const {confirmed,breakout,microAcceptance}=require('./paper-agent-context');
const {projectTimelineContext}=require('./timeline-context-fusion');
const {readLocalInvalidation}=require('./paper-ltb-validity');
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
 if(independent)return {...metadata,state:'INDEPENDENT_ACCEPTANCE',defer:false};
 if(setup==='E1'&&prior5Ceil>0&&price<prior5Ceil&&resistance)
  return {...metadata,state:'IGNICAO_ARMADA',defer:true,reason:'PAPER_E1_AGUARDA_ACEITACAO_1M'};
 if(setup==='E3'&&phaseValue==='F2'&&ema.liveStatus==='OBSERVED'&&ema.liveEma==='NEUTRAL'&&box.state==='NO_CROSS'&&
   (['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.state)||micro.state==='WARMUP'&&resistance))
  return {...metadata,state:'RETOMADA_ARMADA',defer:true,reason:'PAPER_E3_AGUARDA_ACEITACAO_1M'};
 return {...metadata,state:micro.state==='WARMUP'?'UNAVAILABLE':'NO_PROVEN_OBSTRUCTION',defer:false};
}
module.exports={readMicroGate};

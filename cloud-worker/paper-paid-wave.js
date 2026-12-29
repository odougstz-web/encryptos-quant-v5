'use strict';
// Same canonical session. This index is separate from the short, four-close
// execution window so a longer history cannot change a live admission rule.
const {compactClose}=require('./paper-wave-episode');
const {confirmed}=require('./paper-agent-context');
const {observedLiquidation}=require('./paper-wave-ceiling');
const H=3600000,F=300000;
const positive=x=>Number.isFinite(x)&&x>0;
const native=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS',
 'BINANCE_USDM_FINAL_1M_AGGREGATE','BINANCE_USDM_FINAL_15M_AGGREGATE','BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE']);

function paidAnchor(row,session,now){
 if(!session||typeof session!=='string'||!Number.isSafeInteger(now))return null;
 const r=compactClose(row,session,now,Infinity);
 if(!r||!['STOP ESTRUTURAL SURF','STOP 0x0 / ESCADA'].includes(r.reason)||r.netUsd<=0)return null;
 const s=row.closeRecord.snapshot,opened=s.openedSec*1000;
 // A migration timestamp, a virtual milestone and an isolated positive
 // close are all insufficient. Only reconciled, paid quantities qualify.
 if(!Number.isSafeInteger(opened)||opened<=0||opened>=r.closedMs||
    ![1,2].includes(r.partialStage)||!Array.isArray(s.partials)||s.partials.length!==r.partialStage||
    !positive(s.qtyInitial)||!positive(s.qtyOpen)||!positive(s.realizedUsd)||
    s.partials.some((p,i)=>p?.type!=='LIQ'+(i+1)||!positive(p.qty)||!positive(p.netUsd)||
      !Number.isSafeInteger(p.at)||p.at<opened||p.at>r.closedMs||(i&&p.at<s.partials[i-1].at))||
    Math.abs(s.partials.reduce((a,p)=>a+p.qty,0)+s.qtyOpen-s.qtyInitial)>s.qtyInitial*1e-8||
    Math.abs(s.partials.reduce((a,p)=>a+p.netUsd,0)-s.realizedUsd)>1e-7)return null;
 return {...r,openedMs:opened};
}
function indexPaidWaves(positions,session,now){
 const out=Object.create(null);
 for(const p of Object.values(positions||{})){
  const r=paidAnchor(p,session,now);
  if(r)(out[r.symbol]??=[]).push(r);
 }
 for(const group of Object.values(out))group.sort((a,b)=>a.closedMs-b.closedMs);
 return out;
}

function observePaidWave({anchors,symbol,setup,now,price,stream,micro,liquidation,prior}={}){
 if(!anchors?.length||!['E1','E2','E3'].includes(setup)||!positive(price)||!Number.isSafeInteger(now))return null;
 const tail=tf=>confirmed(stream?.closedWindow?.(symbol,tf,240,now)||[],symbol,tf,now,native);
 const h=tail('1h'),f=tail('5m'),end=Math.floor(now/F)*F;
 let uncertain=null,lost=null,held=null;
 for(const a of anchors){
  if(a.symbol!==symbol||a.closedMs>=now)continue;
  const record={mode:'SHADOW_ONLY',symbol,asOfMs:now,anchorPositionId:a.positionId,anchorClosedMs:a.closedMs,anchorExit:a.exit,initialStop:a.initialStop,
    aboveExit:price>a.exit,setup,through:end};
  const start=Math.floor(a.closedMs/F)*F;
  // Prefer the finer tape. If it no longer reaches the exit, bridge whole
  // hours and require an uninterrupted 5m suffix to the last final boundary.
  const step=f[0]?.marketOpenTimeMs<=start?F:H,first=Math.floor(a.closedMs/step)*step;
  const split=step===F?start:Math.floor(now/H)*H;
  const after=[...h.filter(b=>b.marketOpenTimeMs>=first&&b.marketOpenTimeMs<split),
    ...f.filter(b=>b.marketOpenTimeMs>=split)];
  const broken=after.find(b=>b.marketOpenTimeMs>=a.closedMs&&b.low<=a.initialStop);
  if(broken||price<=a.initialStop){
   lost={...record,state:'ANCHOR_INVALIDATED',lostAt:broken?broken.marketCloseTimeMs+1:now};
   continue;
  }
  if(!after.length||after[0].marketOpenTimeMs!==first||after.at(-1).marketCloseTimeMs+1!==end||
     after.some((b,i)=>i&&b.marketOpenTimeMs!==after[i-1].marketCloseTimeMs+1)||after[0].low<=a.initialStop){
   uncertain={...record,state:'ANCHOR_COVERAGE_UNCERTAIN'};
   continue;
  }
  // This is a lower bound from fully observed bars of the paid trade.
  // A micro spring does not by itself accept the previous leader level.
  const inside=[...h,...f].filter(b=>b.marketOpenTimeMs>=a.openedMs&&b.marketCloseTimeMs<a.closedMs);
  const leader=inside.length?Math.max(a.exit,...inside.map(b=>b.high)):null;
  const last=f.at(-1),before=f.at(-2);
  const newBase=micro?.at===now&&micro.setup===setup&&micro.independent===true&&
    prior?.symbol===symbol&&prior.closedMs>=a.closedMs&&prior.closedMs<now&&
    before?.marketOpenTimeMs>=prior.closedMs&&last?.low>before.low&&before.low>a.exit;
  const accepted=leader&&newBase&&price>leader&&before.close>leader&&last.close>leader;
  const demand=observedLiquidation(liquidation,symbol,now)||[before,last].every(b=>
   positive(b?.volume)&&positive(b.observedBuyQuote)&&b.observedBuyQuote<=b.volume&&2*b.observedBuyQuote>b.volume);
  const state=accepted&&demand?'NEW_LEG_EVIDENCE':leader&&price<leader&&last?.close<leader?
    'PAID_WAVE_BELOW_LEADER':'PAID_WAVE_TRACKING';
  held={...record,state,leader,postExitMin:Math.min(...after.map(b=>b.low)),
   rootPositionId:held?.rootPositionId||a.positionId};
 }
 return held||uncertain||lost;
}
module.exports={paidAnchor,indexPaidWaves,observePaidWave};

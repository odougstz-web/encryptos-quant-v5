'use strict';
// Observation only. The actual sizing and the actual reason for refusal are unchanged.
const REASON='PAPER_LOTE_ABAIXO_MINIMO_USDM';
const MINUTE=60000, HORIZON=30*MINUTE, RETENTION=24*60*MINUTE, LIMIT=64;
function describeLotMinimum({veto,receipt,sizeCheck,rules,entry,stop,liq1,leverage,cfg}){
  if(veto!==REASON||!receipt||sizeCheck?.reason!==REASON||cfg.paused||
      !cfg.paperSessionId||!cfg.paperMarginRiskV2||!(stop<entry&&entry<liq1))return null;
  const {qty,notional,minQty,minNotional}=sizeCheck;
  const {stepSize,maxQty}=rules||{};
  const equity=Number(cfg.capitalUsd),marginPct=Number(cfg.paperMarginPct),lossRoePct=Number(cfg.paperLossRoePct);
  if(![qty,notional,minQty,minNotional,stepSize,maxQty,equity,marginPct,lossRoePct,entry,stop,liq1,leverage].every(Number.isFinite)||
      qty<0||notional<0||![minQty,minNotional,stepSize,maxQty,equity,marginPct,lossRoePct,leverage].every(x=>x>0))return null;
  const unitRisk=entry-stop+entry*0.0015; // Same conservative unit risk as PaperExecution for LONG.
  const steps=Math.ceil(Math.max(minQty,minNotional/entry)/stepSize-1e-10);
  let requiredQty=Number((steps*stepSize).toPrecision(14));
  if(requiredQty<minQty||requiredQty*entry<minNotional)requiredQty=Number(((steps+1)*stepSize).toPrecision(14));
  const legalMinimumQty=requiredQty<=maxQty&&requiredQty>=minQty&&requiredQty*entry>=minNotional?requiredQty:null;
  const marginLimitUsd=equity*marginPct/100,lossLimitUsd=marginLimitUsd*lossRoePct/100;
  return {schema:'PAPER_LOT_MINIMUM_SHADOW_V1',mode:'SHADOW_ONLY',executable:false,ledgerConfirmed:false,reason:REASON,
    paperSessionId:cfg.paperSessionId,eventId:receipt.eventId,symbol:receipt.symbol,tf:receipt.tf,setup:receipt.setup,
    observedMs:receipt.observedMs,decidedMs:receipt.decidedMs,contextMs:receipt.contextMs,source:receipt.source,
    entry,stop,reference:liq1,leverage,leverageCap:Number(cfg.leverage)||null,equityUsd:equity,marginLimitUsd,lossLimitUsd,
    planned:{qty,notionalUsd:notional,marginUsd:notional/leverage,estimatedLossUsd:qty*unitRisk},
    exchange:{minQty,minNotionalUsd:minNotional,stepSize,maxQty},
    minimum:{qty:legalMinimumQty,notionalUsd:legalMinimumQty===null?null:legalMinimumQty*entry,
      marginUsd:legalMinimumQty===null?null:legalMinimumQty*entry/leverage,
      estimatedLossUsd:legalMinimumQty===null?null:legalMinimumQty*unitRisk},
    proof:{kind:receipt.kind,openMs:receipt.openMs,scheduledCloseMs:receipt.scheduledCloseMs}};
}
function bucket(r){return [r.paperSessionId,r.symbol,r.setup,Math.floor(r.decidedMs/(15*MINUTE))].join(':');}
function rememberLotMinimum(rows,receipt,now){
  const old=Array.isArray(rows)?rows:[];
  const kept=old.filter(r=>r?.receipt?.decidedMs>=now-RETENTION).slice(0,LIMIT);
  if(receipt&&!kept.some(r=>bucket(r.receipt)===bucket(receipt))){
    kept.unshift({receipt,path:{status:'PENDING',bars:0,nextOpenMs:Math.ceil(receipt.decidedMs/MINUTE)*MINUTE,mfePct:0,maePct:0,firstTouch:null}});
    kept.length=Math.min(kept.length,LIMIT);
  }
  return kept;
}
// Only complete native 1m bins starting AFTER the decision are eligible.
// Never infer the order of a stop/reference touched within the same minute.
function observePath(row,stream,now){
  const r=row.receipt,p=row.path;
  if(!r||!p||p.status==='COMPLETE'||p.status==='INCOMPLETE'||now<p.nextOpenMs+MINUTE)return row;
  const end=Math.ceil(r.decidedMs/MINUTE)*MINUTE+HORIZON;
  if(!stream?.availableClosedBars)return row;
  let bars;try{bars=stream.availableClosedBars(r.symbol,'1m',120,now)||[];}catch(_){return row;}
  const byOpen=new Map(bars.map(b=>[b.marketOpenTimeMs,b]));
  const next={...p};
  while(next.nextOpenMs<end&&next.nextOpenMs+MINUTE<=now){
    const b=byOpen.get(next.nextOpenMs);
    if(!b||b.marketSource!=='BINANCE_USDM'||b.marketSymbol!==r.symbol||b.marketTf!=='1m'||
      b.marketCloseTimeMs!==next.nextOpenMs+MINUTE-1||!(b.marketObservedAtMs>b.marketCloseTimeMs&&b.marketObservedAtMs<=now)||
      !([b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close))){
      if(now>=end+MINUTE)next.status='INCOMPLETE';
      break;
    }
    next.bars++;next.status='OBSERVED';
    next.mfePct=Math.max(next.mfePct,(b.high/r.entry-1)*100);
    next.maePct=Math.min(next.maePct,(b.low/r.entry-1)*100);
    if(!next.firstTouch){
      const s=b.low<=r.stop,t=b.high>=r.reference;
      if(s||t)next.firstTouch={kind:s&&t?'AMBIGUOUS':s?'STOP_REFERENCE':'LIQUIDITY_REFERENCE',openMs:b.marketOpenTimeMs};
    }
    next.nextOpenMs+=MINUTE;
  }
  if(next.nextOpenMs===end)next.status='COMPLETE';
  return JSON.stringify(next)===JSON.stringify(p)?row:{receipt:r,path:next};
}
module.exports={describeLotMinimum,rememberLotMinimum,observePath};

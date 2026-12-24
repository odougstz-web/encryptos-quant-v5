'use strict';
// Only PAPER sizing. Leave strategy, target prices, existing positions and the
// immutable v1.4 source untouched. Never shorten a structural invalidation level.
const COST_PCT=0.15;
function structuralRisk({rows,entry,setup,cfg,reentry=null}){
  const fail=(reason,details={})=>({ok:false,reason,...details});
  if(!Array.isArray(rows)||rows.length<45||!Number.isFinite(entry)||entry<=0)
    return fail('PAPER_ESTRUTURA_SEM_HISTORICO');
  const closed=rows.slice(0,-1), live=rows.at(-1);
  // Match the original closed-candle ATR, EMA21 and shelf geometry, before
  // its historical distance clamp. The live low is used only for E3.
  const first=closed[0];
  let atr=Math.max(1e-12,first.high-first.low), ema21=first.close;
  for(let i=1;i<closed.length;i++){
    const cur=closed[i], prev=closed[i-1];
    const tr=Math.max(cur.high-cur.low,Math.abs(cur.high-prev.close),Math.abs(cur.low-prev.close));
    atr=i<14?(atr*i+tr)/(i+1):(atr*13+tr)/14;
    ema21=cur.close*(2/22)+ema21*(1-2/22);
  }
  if(!(atr>0))atr=entry*0.012;
  const shelf=Math.min(...closed.slice(-6).map(b=>b.low));
  const micro=reentry?.status==='READY'&&reentry.watchVersion===2&&
    reentry.symbol===live.marketSymbol&&Number.isFinite(reentry.defendedLow)&&
    Number.isFinite(reentry.structuralStop)&&(reentry.newWave===true?reentry.structuralStop>0:reentry.structuralStop>reentry.floor)&&
    reentry.structuralStop<reentry.defendedLow&&reentry.defendedLow<entry&&entry>=reentry.reclaimHigh;
  const anchor=micro?reentry.defendedLow:setup==='E3'?Math.min(shelf,live.low):Math.min(shelf,ema21);
  const buffer=micro?anchor-reentry.structuralStop:atr*(setup==='E3'?0.20:0.22);
  const stop=Number((anchor-buffer).toPrecision(12));
  const dist=(entry-stop)/entry*100;
  const marginPolicy=cfg.paperMarginRiskV2===true;
  const cap=marginPolicy?null:Math.min(3.5,Number(cfg.maxStopPct)>0?Number(cfg.maxStopPct):3.5);
  const data={anchor,buffer,stop,stopDistPct:dist,maxStopPct:cap,...(micro?{source:reentry.route,confirmedMs:reentry.confirmedMs}:{} )};
  if(!(stop>0&&stop<entry))return fail('PAPER_STOP_ESTRUTURAL_INVALIDO',data);
  if(!marginPolicy&&dist>cap+1e-9)return fail('PAPER_STOP_ESTRUTURAL_ACIMA_TETO',data);
  const levCap=Math.max(1,Math.floor(Number(cfg.leverage)||1));
  const budget=Number(marginPolicy?cfg.paperLossRoePct:cfg.riskBudgetRoePct);
  if(marginPolicy&&(!(budget>0&&budget<=50)||!(cfg.paperMarginPct>0&&cfg.paperMarginPct<=100)))return fail('PAPER_ORCAMENTO_MARGEM_INVALIDO',data);
  const adaptive=cfg.adaptiveLeverageEnabled===true;
  const leverage=adaptive?Math.min(levCap,Math.floor((Number.isFinite(budget)&&budget>0?budget:11)/(dist+COST_PCT)+1e-10)):levCap;
  if(leverage<1||marginPolicy&&(dist+COST_PCT)*leverage>budget+1e-9)return fail('PAPER_ORCAMENTO_ROE_INVIAVEL',data);
  return {ok:true,...data,...(marginPolicy?{riskPolicy:'STRUCTURAL_MARGIN_V2',marginPct:cfg.paperMarginPct,lossRoePct:budget}:{}),leverage,leverageCap:levCap,adaptive,budgetRoePct:adaptive?(Number.isFinite(budget)&&budget>0?budget:11):null,
    estimatedStopRoePct:-(dist+COST_PCT)*leverage};
}
module.exports={structuralRisk};

// Counterfactual only. Never changes an order, a Desk limit or an open position.
function observeWideStop(plan,entry,cfg){
  if(plan?.reason!=='PAPER_STOP_ESTRUTURAL_ACIMA_TETO'||!(plan.stop>0&&plan.stop<entry))return null;
  const leverage=Math.min(3,Math.floor(Number(cfg.leverage)));
  const size=require('../js/strategy/paper-execution').size(entry,plan.stop,Number(cfg.capitalUsd),Number(cfg.riskPerTradePct),leverage);
  if(!size)return null;
  return {mode:'SHADOW_ONLY',entry,stop:plan.stop,stopDistPct:plan.stopDistPct,leverage,
    stopRoePct:-(plan.stopDistPct+COST_PCT)*leverage,qty:size.qty,marginUsd:size.marginUsd,riskUsd:size.riskUsd};
}
module.exports.observeWideStop=observeWideStop;

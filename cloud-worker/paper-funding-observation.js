'use strict';
// Diary only. Rates are settled native values; no estimated rate becomes a
// credit/debit in the account. Position sizing and learned returns unchanged.
function observeSettledFunding(w,pool,now,openedAt){
  if(!w||!Number.isSafeInteger(now)||!Number.isSafeInteger(openedAt))return null;
  const old=w.paperFundingDiary;
  if(!pool||pool.symbol!==w.symbol||pool.source!=='BINANCE_USDM'||!Array.isArray(pool.fundingSettlements)||
      !Number.isSafeInteger(pool.generatedAt)||pool.generatedAt>now||now-pool.generatedAt>30*60000)
    return old?{...old,status:old.events?.length?'PARTIAL_COVERAGE':'UNAVAILABLE'}:{mode:'DIARY_ONLY',status:'UNAVAILABLE',events:[]};
  const initial=Number(w.qtyInitial??w.sizingSnapshot?.plannedQty);
  const partials=Array.isArray(w.partials)?w.partials:[];
  const events=new Map((old?.events||[]).map(x=>[x.fundingTime,x]));
  for(const r of pool.fundingSettlements){
    if(!(r.fundingTime>openedAt&&r.fundingTime<now&&Number.isFinite(r.rate)&&r.markPrice>0)||events.has(r.fundingTime))continue;
    let qty=initial;
    if(!(qty>0)||partials.some(p=>!Number.isSafeInteger(p.at)||!Number.isFinite(p.qty)||p.qty<=0||Math.abs(p.at-r.fundingTime)<60000)){
      events.set(r.fundingTime,{...r,status:'QUANTITY_UNCERTAIN'});continue;
    }
    for(const p of partials)if(p.at<r.fundingTime)qty-=p.qty;
    if(!(qty>0))continue;
    const netUsd=Number(((w.side==='SHORT'?1:-1)*qty*r.markPrice*r.rate).toFixed(8));
    events.set(r.fundingTime,{...r,qty,netUsd,status:'OBSERVED_SETTLED'});
  }
  const rows=[...events.values()].sort((a,b)=>a.fundingTime-b.fundingTime).slice(-100);
  const complete=pool.fundingSettlements.length>0&&pool.fundingSettlements[0].fundingTime<=openedAt;
  return {mode:'DIARY_ONLY',status:complete&&!rows.some(r=>r.status!=='OBSERVED_SETTLED')?'OBSERVED':'PARTIAL_COVERAGE',
     events:rows,observedNetUsd:rows.filter(r=>r.status==='OBSERVED_SETTLED').reduce((a,b)=>a+b.netUsd,0)};
}
module.exports={observeSettledFunding};

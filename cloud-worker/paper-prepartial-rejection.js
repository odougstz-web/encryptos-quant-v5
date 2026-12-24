'use strict';
// First partial proposal from a previously observed firm native ASK,
// followed by a failed test and multi-frame confirmation. Estimated pools
// never count as a fill. Shadow first until prospective evidence exists.
const {confirmed}=require('./paper-agent-context');
const unified=require('../js/strategy/unified-paper-engine');
const expiry=5*60000;
function firmAsk(book,symbol,px,now,w){
 if(book?.symbol!==symbol||book.ok!==true||book.bookFeed!=='USD_M_DEPTH20_WS'||!Number.isSafeInteger(book.ts)||
    now-book.ts<0||now-book.ts>5000||!(book.refPrice>0)||Math.abs(book.refPrice/px-1)>.02)return null;
 return (book.topAskWalls||[]).filter(a=>a.side==='ASK'&&a.isFirm===true&&a.isSpoofSuspect===false&&
   a.exchanges?.length===1&&a.exchanges[0]==='BINANCE_PERP'&&a.usd>0&&a.price>Math.max(w.entry,px)&&a.price<w.liq1)
   .sort((a,b)=>a.price-b.price)[0]||null;
}
function expanding(bars){
 return bars.length===3&&['high','low','close'].every(k=>bars[0][k]<bars[1][k]&&bars[1][k]<bars[2][k]);
}
function observePrePartial({w,book,live,one,five,quarter,hour,native,now}){
 if(w?.paperPrePartialRejectionVersion!==1||w.side!=='LONG'||w.partialStage!==0||w.paperPrePartialRejection?.state==='CONFIRMED')return null;
 const px=live?.close,at=live?.marketObservedAtMs;
 if(!(px>w.stop&&px<w.liq1)||live?.marketSymbol!==w.symbol||live.marketSource!=='BINANCE_USDM'||
    live.marketTf!=='1m'||live.marketTransport!=='BINANCE_USDM_PUBLIC_WS'||!Number.isSafeInteger(at)||now-at<0||now-at>14000)return null;
 const previous=w.paperPrePartialRejection;
 let arm=previous?.state==='ARMED'&&now-previous.seenAt<=expiry?previous:null;
 if(arm){
   const b=confirmed(one,w.symbol,'1m',now);
   // The tested wall was known before the whole test candle. No inference
   // about whether the book order was executed: only price rejection.
   const test=b.find(x=>x.marketOpenTimeMs>=arm.seenAt&&x.high>=arm.level&&x.close<arm.level);
   const failed=test&&b.find(x=>x.marketOpenTimeMs>test.marketOpenTimeMs&&x.close<test.low);
   const f=confirmed(five,w.symbol,'5m',now).slice(-3);
   const q=confirmed(quarter,w.symbol,'15m',now).slice(-3);
   const h=confirmed(hour,w.symbol,'1h',now).slice(-3);
   const macroKnown=q.length===3&&h.length===3,macroExpanding=expanding(q)||expanding(h);
   const nativeFresh=Number.isSafeInteger(native?.asOfMs)&&native.asOfMs>=arm.seenAt&&native.asOfMs<=now&&now-native.asOfMs<=120000;
   const below5=f.length>=2&&f.at(-1).marketCloseTimeMs+1>=test?.marketCloseTimeMs+1&&f.at(-1).close<f.at(-2).low;
   // Only positive net at the observed mark, never manufacture a realization from a loss.
   const profitable=px>w.entry*(1+.0015/2)/(1-.0015/2);
   if(test&&failed&&px<test.low&&profitable&&below5&&macroKnown&&!macroExpanding&&nativeFresh&&Number.isFinite(native.oiTrend5)&&native.oiTrend5<0)
     return {state:'CONFIRMED',version:1,level:arm.level,seenAt:arm.seenAt,source:arm.source,wallUsd:arm.wallUsd,
       confirmedAt:failed.marketCloseTimeMs+1,observedAt:at,price:px,broken:test.low,oiTrend5:native.oiTrend5,macroState:'NOT_EXPANDING',mode:'SHADOW_ONLY'};
   return null;
 }
 // Bounded writes: a prior arm must expire before another one is saved.
 const ask=firmAsk(book,w.symbol,px,now,w);
 return ask?{version:1,state:'ARMED',level:ask.price,wallUsd:ask.usd,seenAt:book.ts,source:'BOOK_USDM_FIRM_ASK',mode:'SHADOW_ONLY'}:null;
}
// Calculate an executable-size counterfactual with the existing Paper
// transition and fees, including small-wallet lot rounding. Never commit it.
function projectFirstPartial(w,proposal,cfg){
 if(proposal?.state!=='CONFIRMED'||w.partialStage!==0||!(proposal.price>w.entry&&proposal.price<w.liq1))return null;
 const result=unified.transition({...w,liq1:proposal.price},proposal.price,null,cfg);
 const leg=result.ok&&result.events.find(e=>e.type==='LIQ1'&&e.qty>0);
 return leg?{mode:'SHADOW_ONLY',qty:leg.qty,netUsd:leg.netUsd,remainingQty:result.position.qtyOpen,protectedStop:result.position.stop}:null;
}
module.exports={observePrePartial,firmAsk,expanding,projectFirstPartial};

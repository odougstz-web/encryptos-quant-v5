'use strict';
// Manual PAPER exits for modern positions must use the same native price
// freshness contract as the structural exit monitor. No eAssets/entry fallback.
function manualNativeQuote(stream,symbol,now){
  const q=stream?.window?.(symbol,'1m',1,now)?.at(-1);
  if(q?.marketSource!=='BINANCE_USDM'||q.marketSymbol!==symbol||q.marketTf!=='1m'||
    q.marketTransport!=='BINANCE_USDM_PUBLIC_WS'||!Number.isSafeInteger(now)||
    !Number.isSafeInteger(q.marketObservedAtMs)||now-q.marketObservedAtMs<0||now-q.marketObservedAtMs>14000||
    q.marketOpenTimeMs!==Math.floor(now/60000)*60000||q.marketCloseTimeMs!==q.marketOpenTimeMs+59999||
    q.marketObservedAtMs<q.marketOpenTimeMs||!Number.isFinite(q.close)||q.close<=0)return null;
  return {price:q.close,observedAt:q.marketObservedAtMs};
}
module.exports={manualNativeQuote};

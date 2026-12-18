// Research only. This module never authorizes orders or modifies E1/E2/E3.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosLiquidityWatch = api;
})(globalThis, function () {
  'use strict';
  const WINDOW = 4;
  const seconds = {'1m':60,'3m':180,'5m':300,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'1d':86400};
  const labels = {
    NO_DATA:'Fluxo perpétuo indisponível',
    IDLE:'Sem pressão recente na base',
    WATCH_BASE:'Venda na base · aguardar retomada',
    WATCH_SWEEP:'Varredura recuperada · aguardar fluxo',
    WAIT_FLOW:'Máxima recuperada · aguardar confirmação do fluxo',
    INVALIDATED:'Fechamento abaixo da mínima de referência',
    WAIT_PULLBACK:'Retomada esticada · aguardar pullback',
    RECLAIM:'Retomada com fluxo comprador'
  };

  // Use raw USD-M quote volumes. Never consume directional estimates or spot proxies.
  function observedBuy(k, perp) {
    const buy = k[10], total = k[7];
    const numeric = x => typeof x === 'number' || (typeof x === 'string' && x.trim() !== '');
    return perp && numeric(buy) && numeric(total) && Number.isFinite(+total) &&
      +total > 0 && +buy >= 0 && +buy <= +total ? +buy : null;
  }

  function metrics(bars, i) {
    const bar = bars[i];
    const floor = Math.min(...bars.slice(i-10,i).map(b=>b.low));
    let ranges = 0;
    for (let j=i-13; j<=i; j++) {
      const b = bars[j], prev = bars[j-1].close;
      ranges += Math.max(b.high,prev)-Math.min(b.low,prev);
    }
    const atr = Math.max(ranges/14,bar.close*0.0025);
    const recent = bars.slice(i-3,i+1);
    const cvd = recent.reduce((sum,b)=>sum+2*b.observedBuyQuote-b.volume,0);
    const volume = recent.reduce((sum,b)=>sum+b.volume,0);
    return {floor,atr,cvdPct:100*cvd/volume, buyShare:bar.observedBuyQuote/bar.volume};
  }

  function inspect(bars, {tf,side,asOfSec,minTakerRatio}) {
    const step = seconds[tf];
    const result = (state, extra) => ({version:1,state,label:labels[state],...extra});
    if (side !== 'LONG') return null;
    if (!step || !Array.isArray(bars) || !Number.isFinite(asOfSec) ||
        !Number.isFinite(minTakerRatio) || minTakerRatio <= 0) return result('NO_DATA');
    const last = bars.length-1;
    if (last < 14+WINDOW || !bars[last] || asOfSec-bars[last].time < step ||
        asOfSec-bars[last].time >= 2*step) return result('NO_DATA');
    for(let i=last-14-WINDOW; i<=last; i++) {
      const b=bars[i];
      if (!b || b.time !== bars[last].time-(last-i)*step || !Number.isSafeInteger(b.time) ||
          ![b.low,b.open,b.high,b.close,b.observedBuyQuote,b.volume].every(Number.isFinite) ||
          b.low<=0 || b.low>Math.min(b.open,b.close) || b.high<Math.max(b.open,b.close) ||
          b.volume<=0 || b.observedBuyQuote<0 || b.observedBuyQuote>b.volume) return result('NO_DATA');
    }
    const bar=bars[last], now=metrics(bars,last);
    for (let i=last; i>=last-WINDOW; i--) {
      const a=bars[i], base=metrics(bars,i);
      if (base.buyShare >= 0.96/1.96 || base.cvdPct >= 0 ||
          a.close < base.floor || a.close-base.floor > 1.25*base.atr) continue;
      const swept = a.low < base.floor*0.9992 && a.close > base.floor;
      const info = {anchorSec:a.time,anchorCvd4Pct:+base.cvdPct.toFixed(2),
        takerRatio: now.buyShare < 1 ? +(now.buyShare/(1-now.buyShare)).toFixed(3) : null,
        candleSec:bar.time,barsAfter:last-i,swept,
        referenceLow:a.low,referenceHigh:a.high,cvd4Pct:+now.cvdPct.toFixed(2)};
      for (let j=i+1; j<=last; j++) {
        const b=bars[j];
        if (b.close<a.low) return result('INVALIDATED',info);
        const flow=metrics(bars,j);
        if (b.close<=a.high || b.close<=b.open) continue;
        const extended = b.close-base.floor>1.9*flow.atr;
        if (flow.cvdPct<=base.cvdPct || flow.buyShare<minTakerRatio/(1+minTakerRatio)) {
          if (j===last) return result(extended?'WAIT_PULLBACK':'WAIT_FLOW',info);
          continue;
        }
        if (extended) return result('WAIT_PULLBACK',info);
        // Mark only the first confirming candle for this reference.
        return j===last ? result('RECLAIM',info) : result('IDLE');
      }
      return result(swept?'WATCH_SWEEP':'WATCH_BASE',info);
    }
    return result('IDLE');
  }
  // Keep real quote-flow provenance and explain why a complete window was rejected.
  function quarterWindow(bars, tf, asOfSec) {
    const step = seconds[tf];
    const empty = reason => ({bars:[],reason});
    if (!step || 900%step || !Array.isArray(bars) || !Number.isFinite(asOfSec)) return empty('NO_COMPATIBLE_SERIES');
    const count = 900/step, end = Math.floor(asOfSec/900)*900;
    const parts = bars.filter(b=>b && b.time>=end-19*900 && b.time<end);
    if (parts.length!==19*count) return empty('MISSING_CLOSED_BARS');
    const out = [];
    for (let i=0; i<parts.length; i+=count) {
      const group=parts.slice(i,i+count);
      const time=end-19*900+i*step;
      if (group.some((b,j)=>b.time!==time+j*step)) return empty('MISSING_CLOSED_BARS');
      if (group.some(b=>!Number.isFinite(b.observedBuyQuote) || !Number.isFinite(b.volume) ||
          !(b.volume>0) || b.observedBuyQuote<0 || b.observedBuyQuote>b.volume)) return empty('MISSING_OBSERVED_FLOW');
      if (group.some(b=>![b.low,b.open,b.high,b.close].every(Number.isFinite) ||
          !(b.low>0 && b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close)))) return empty('INVALID_CANDLE');
      out.push({time,open:group[0].open,close:group[count-1].close,
        high:Math.max(...group.map(b=>b.high)), low:Math.min(...group.map(b=>b.low)),
        volume:group.reduce((sum,b)=>sum+b.volume,0),
        observedBuyQuote:group.reduce((sum,b)=>sum+b.observedBuyQuote,0)});
    }
    return {bars:out,reason:null};
  }

  function closedQuarters(bars, tf, asOfSec) {
    return quarterWindow(bars, tf, asOfSec).bars;
  }

  function selectFlowContext(series, asOfSec) {
    let failed = {bars:[],reason:'NO_COMPATIBLE_SERIES',tf:null};
    for (const {bars,tf} of series || []) {
      const window = quarterWindow(bars,tf,asOfSec);
      if (window.bars.length) return {...window,tf};
      if (window.reason === 'MISSING_OBSERVED_FLOW' ||
          (window.reason !== 'NO_COMPATIBLE_SERIES' && failed.reason === 'NO_COMPATIBLE_SERIES')) failed = {...window,tf};
    }
    return failed;
  }

  function observedPerpBar(k, asOfMs) {
    if (!Array.isArray(k) || !Number.isFinite(asOfMs) || !(Number(k[6]) > 0 && Number(k[6]) < asOfMs)) return null;
    const vol = observedBuy(k, true);
    if (vol === null) return null;
    return {time: Math.floor(Number(k[0])/1000),open:+k[1],high:+k[2],low:+k[3],close:+k[4],
      volume:+k[7],observedBuyQuote:vol};
  }
  // Qualify an existing Cloud signal, never a standalone entry.
  function confluence(watch, decision) {
    const agents = decision.agents || [];
    const required = ['A1','A2','A3','A4','A5','A6','A7','A9','A10'];
    return watch?.state === 'RECLAIM' && decision.verdict === 'APPROVED' &&
      decision.trigger === true && agents.length === 12 &&
      !agents.some(a=>a.vote==='VETO') &&
      required.every(id=>agents.some(a=>a.id===id && a.vote==='OK')) &&
      Number.isFinite(decision.oiTrend5m) && decision.oiTrend5m>0 &&
      Number.isFinite(decision.lsr5m) && decision.lsr5m>0 &&
      Number.isFinite(decision.tradesRatio) && decision.tradesRatio>1;
  }
  return {inspect,observedBuy,observedPerpBar,closedQuarters,selectFlowContext,confluence};
});

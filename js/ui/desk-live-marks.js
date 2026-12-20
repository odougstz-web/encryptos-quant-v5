(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../strategy/paper-execution.js'));
  else root.EncryptosDeskLiveMarks = factory(root.EncryptosPaperExecution);
})(globalThis, function (paper) {
  'use strict';
  const symbolOK = s => typeof s === 'string' && /^[A-Z0-9]{2,24}USDT$/.test(s);
  const positive = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const supported = new Set(['DIRECT_USD_M_WEBSOCKET','DIRECT_USD_M','RECOVERED_USD_M_CLOSED_WINDOW']);
  const MAX_AGE = 8000;

  // Only positions with a verified Binance USD-M legacy entry receipt use this feed.
  // Other Paper origins are not mixed with a similarly named contract.
  function basis(row, record) {
    const receipt = record?.snapshot?.legacyPaperReceipt;
    if (!row || !record || row.source !== 'PAPER_CLOUD' || row.status !== 'OPEN' ||
        record.status !== 'OPEN' || record.source !== row.source || row.symbol !== record.symbol ||
        row.side !== record.side || !['LONG','SHORT'].includes(row.side) || row.entry !== record.entry ||
        !symbolOK(row.symbol) || receipt?.kind !== 'PAPER_LEGACY_V14_INTRABAR' ||
        receipt.symbol !== row.symbol || receipt.side !== row.side || !supported.has(receipt.source) ||
        !positive(record.entry) || !positive(record.marginUsd) || !positive(record.remainingQty) ||
        !positive(record.openedAt) || !Number.isFinite(record.realizedNetUsd) ||
        (Number.isFinite(row.remainingFraction) && row.remainingFraction !== record.remainingFraction)) return null;
    return {symbol:row.symbol, side:row.side, entry:record.entry, margin:record.marginUsd,
      remainingQty:record.remainingQty, realized:record.realizedNetUsd,
      openedAt: record.openedAt < 1e12 ? record.openedAt*1000 : record.openedAt};
  }
  function quoteEvent(packet, now = Date.now()) {
    const q = packet?.data;
    const ts = q?.E;
    if (q?.e !== 'markPriceUpdate' || !symbolOK(q.s) ||
        packet.stream !== q.s.toLowerCase()+'@markPrice@1s' ||
        !Number.isSafeInteger(ts) || ts - now > 1500 || now - ts > MAX_AGE ||
        typeof q.p !== 'string' || !positive(Number(q.p))) return null;
    return {symbol:q.s, ts, price:Number(q.p)};
  }
  function estimate(row, q, now = Date.now()) {
    if (!row || !q || q.symbol !== row.symbol || q.ts < row.openedAt ||
        q.ts-now>1500 || now-q.ts>MAX_AGE || !positive(q.price) || !paper?.leg) return null;
    const net = row.realized + paper.leg(row.side,row.entry,q.price,row.remainingQty).netUsd;
    return Number.isFinite(net) ? {price:q.price, roe:net/row.margin*100} : null;
  }
  function createFeed({WebSocketCtor,onQuote}) {
    let wanted = '', socket = null, retry = null, timeout = null, delay = 1500;
    const quotes=new Map();
    function dispose() {
      clearTimeout(timeout);clearTimeout(retry);retry=null;timeout=null;
      const old=socket;socket=null;
      if(old)try {old.close();} catch (_) {}
      quotes.clear();
    }
    function start() {
      if (!wanted || !WebSocketCtor) return;
      const params=wanted.split(',').map(s=>s.toLowerCase()+'@markPrice@1s').join('/');
      let ws;
      try {ws=new WebSocketCtor('wss://fstream.binance.com/market/stream?streams='+params);}
      catch (_) {return again();}
      socket=ws;
      function watchdog() {
        clearTimeout(timeout);
        timeout=setTimeout(()=>{if(socket===ws)try {ws.close();} catch (_) {}},12000);
      }
      watchdog();
      ws.onerror=()=>{if(socket===ws)try {ws.close();} catch (_) {}};
      ws.onclose=()=>{if(socket===ws){dispose();onQuote();again();}};
      ws.onmessage=event=>{
        if(socket!==ws)return;
        try {
          const q=quoteEvent(JSON.parse(event.data));
          if(!q || !wanted.split(',').includes(q.symbol) || (quotes.has(q.symbol)&&q.ts<=quotes.get(q.symbol).ts)) return;
          watchdog();
          delay=1500;quotes.set(q.symbol,q);onQuote();
        } catch (_) {}
      };
    }
    function again() {
      if(!wanted||retry)return;
      retry=setTimeout(()=>{retry=null;start();},delay);
      delay=Math.min(delay*2,30000);
    }
    function setSymbols(symbols) {
      const next=[...new Set(symbols.filter(symbolOK))].sort().slice(0,50).join(',');
      if(next===wanted)return;
      dispose();wanted=next;delay=1500;start();
    }
    return {setSymbols, get:symbol=>quotes.get(symbol)};
  }
  return {basis,quoteEvent,estimate,createFeed};
});

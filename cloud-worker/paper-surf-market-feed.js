'use strict';
const {bookContext,liquidationWindows}=require('../js/market/liquidity-context.js');
const BASE='wss://fstream.binance.com';
const ROUTES={depth:{route:'public',suffix:'@depth20@500ms'},force:{route:'market',stream:'!forceOrder@arr'}};
const valid=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
const n=x=>(typeof x==='number'||(typeof x==='string'&&x.trim()))?Number(x):NaN;
const positive=x=>Number.isFinite(x)&&x>0;
const within=(t,now,age)=>Number.isSafeInteger(t)&&t<=now+500&&now-t<=age;
function decodeDepth(d,now){
  if(d?.e!=='depthUpdate'||!within(d.E,now,10000)||!Number.isSafeInteger(d.u)||d.u<=0)return null;
  const toSide=(raw,direction)=>{
    if(!Array.isArray(raw)||!raw.length||raw.length>20)return null;
    const vals=raw.map(r=>Array.isArray(r)?[n(r[0]),n(r[1])]:[]);
    if(vals.some(([px,qty])=>!positive(px)||!Number.isFinite(qty)||qty<0))return null;
    return vals.filter(x=>x[1]>0).sort((a,b)=>direction*(a[0]-b[0]));
  };
  const bids=toSide(d.b,-1),asks=toSide(d.a,1);
  if(!bids?.length||!asks?.length||bids[0][0]>=asks[0][0])return null;
  return {t:d.E,u:d.u,bids,asks,mid:(bids[0][0]+asks[0][0])/2};
}
function decodeLiquidation(d,now){
  const o=d?.o;
  if(d?.e!=='forceOrder'||(d.st!==undefined&&d.st!==1)||(o?.st!==undefined&&o.st!==1)||!within(d.E,now,12000)||!within(o?.T,now,12000)||o.X!=='FILLED'||!['BUY','SELL'].includes(o.S))return null;
  const price=n(o.ap),qty=n(o.z);
  if(!positive(price)||!positive(qty)||!Number.isFinite(price*qty))return null;
  return {ts:o.T,receivedAt:now,side:o.S==='BUY'?'SHORT_LIQ':'LONG_LIQ',usd:price*qty,price,key:[o.T,o.S,price,qty].join('/')};
}
function notableWalls(cur,prev,side){
  if(cur.t-prev.t<1500||cur.t-prev.t>8500)return [];
  const a=side==='BID'?cur.bids:cur.asks,b=side==='BID'?prev.bids:prev.asks;
  if(a.length<7||b.length<7)return [];
  const values=a.map(([px,q])=>px*q).sort((x,y)=>x-y);
  const minimum=Math.max(5000,3*values[values.length>>1]);
  return a.flatMap(([price,qty])=>{
    const usd=price*qty;
    if(usd<minimum||!b.some(([p,q])=>p===price&&p*q>=Math.max(minimum,usd*0.5)))return [];
    return [{price,usd,side,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP'],proof:'DEPTH20_PERSISTENT_2_SNAPSHOTS'}];
  });
}

function createSurfMarketFeed({now=Date.now,makeSocket}={}){
  const factory=makeSocket||(typeof WebSocket==='function'?(url=>new WebSocket(url)):null);
  const states=Object.fromEntries(Object.keys(ROUTES).map(k=>[k,{socket:null,open:false,retry:0,key:'',messageAt:0,connectedAt:0}]));
  let wanted=new Set(), tracked=new Map(), depth=new Map(), contextEvents=new Map();
  const close=(key)=>{
    const x=states[key],old=x.socket;x.socket=null;x.open=false;x.messageAt=0;x.connectedAt=0;
    if(old)try{old.close();}catch(_){}
    if(key==='depth')depth.clear();
    if(key==='force')contextEvents.clear();
  };
  function receive(key,raw){
    let p;try{p=JSON.parse(raw);}catch{return;}
    const at=now();
    if(key==='depth'){
      const d=p?.data,s=d?.s;
      if(!wanted.has(s)||p.stream!==s.toLowerCase()+ROUTES.depth.suffix)return;
      const frame=decodeDepth(d,at),old=depth.get(s);
      if(!frame||(old&&frame.u<=old.cur.u))return;
      const recent=[...(old?.recent||[]).filter(x=>frame.t-x.t<=6000),frame].slice(-16);
      const anchor=[...recent].reverse().find(x=>frame.t-x.t>=1500);
      const topBidWalls=anchor?notableWalls(frame,anchor,'BID'):[],topAskWalls=anchor?notableWalls(frame,anchor,'ASK'):[];
      depth.set(s,{cur:frame,recent,topAskWalls,topBidWalls});
      states[key].messageAt=at;
      return;
    }
    // One all-market socket: rank changes don't disconnect the open-position
    // feed. Retain only the already selected Top10 and managed positions.
    if(p.stream!==ROUTES.force.stream)return;
    states.force.messageAt=at;
    for(const d of (Array.isArray(p.data)?p.data:[p.data])){
      const s=d?.o?.s;
      if(!tracked.has(s))continue;
      const e=decodeLiquidation(d,at);
      if(!e||e.ts<Math.max(tracked.get(s),states.force.connectedAt))continue;
      const history=(contextEvents.get(s)||[]).filter(x=>at-x.ts<=900000);
      if(!history.some(x=>x.key===e.key))history.push(e);
      contextEvents.set(s,history.slice(-1200));
    }
  }
  function update(symbols,preEntry=[]){
    const list=[...new Set((symbols||[]).filter(valid))].slice(0,25).sort();
    const priority=[...new Set([...(symbols||[]).filter(valid).slice(0,25),...(preEntry||[]).filter(valid).slice(0,10)])].slice(0,35);
    const at=now(), keep=new Set(priority);
    for(const s of tracked.keys())if(!keep.has(s)){tracked.delete(s);contextEvents.delete(s);}
    for(const s of priority)if(!tracked.has(s))tracked.set(s,at);
    wanted=new Set(list);
    for(const [k,r] of Object.entries(ROUTES)){
      const x=states[k],key=k==='depth'?list.join(','):(priority.length?r.stream:'');
      if(x.key!==key){close(k);x.key=key;}
      if(k==='depth'&&x.socket&&x.messageAt&&at-x.messageAt>20000)close(k);
      if(!key||!factory||x.socket||at<x.retry)continue;
      x.retry=at+8000;
      try{
        const joined=k==='depth'?list.map(s=>s.toLowerCase()+r.suffix).join('/'):r.stream;
        const ws=factory(BASE+'/'+r.route+'/stream?streams='+joined);
        x.socket=ws;
        ws.addEventListener('open',()=>{if(x.socket===ws){x.open=true;x.messageAt=now();x.connectedAt=x.messageAt;}});
        ws.addEventListener('message',e=>{if(x.socket===ws&&typeof e.data==='string')receive(k,e.data);});
        ws.addEventListener('error',()=>{if(x.socket===ws){close(k);x.retry=now()+30000;}});
        ws.addEventListener('close',()=>{if(x.socket===ws)close(k);});
      }catch(_){x.retry=at+30000;}
    }
  }
  function liquidationObservation(symbol,at=now()){
    if(!states.force.open||!tracked.has(symbol))return null;
    const connectedAt=Math.max(states.force.connectedAt,tracked.get(symbol));
    if(!(connectedAt>0&&connectedAt<=at))return null;
    const samples=(contextEvents.get(symbol)||[]).filter(e=>e.receivedAt<=at&&e.ts>=connectedAt&&e.ts<=at&&at-e.ts<=900000);
    const windows=liquidationWindows(samples,connectedAt,at);
    return {symbol,source:'USD_M_FORCE_ORDER_SAMPLE',asOfMs:at,connectedAt,samples,windows:windows?.windows||[]};
  }
  // Final minute aggregate available only after 15s allowed lateness.
  // A single slot per clock minute limits storage even as symbols rotate.
  function completedMinute(end,at=now()){
    if(!Number.isSafeInteger(end)||end%60000||at<end+15000||at-end>180000||!states.force.open)return null;
    const symbols={};
    for(const s of tracked.keys()){
      const coverageStart=Math.max(states.force.connectedAt,tracked.get(s),end-60000);
      if(coverageStart>=end)continue;
      const rows=(contextEvents.get(s)||[]).filter(e=>e.receivedAt<=at&&e.ts>=coverageStart&&e.ts<end);
      const side=kind=>{
        const hits=rows.filter(e=>e.side===kind),usd=hits.reduce((n,e)=>n+e.usd,0);
        return hits.length?[hits.length,Math.round(usd),Math.min(...hits.map(e=>e.price)),Math.max(...hits.map(e=>e.price)),hits.reduce((n,e)=>n+e.usd*e.price,0)/usd]:[0,0,null,null,null];
      };
      symbols[s]={coverageSec:Math.floor((end-coverageStart)/1000),short:side('SHORT_LIQ'),long:side('LONG_LIQ')};
    }
    return Object.keys(symbols).length?{version:1,endMs:end,source:'USD_M_FORCE_ORDER_SAMPLE',symbols}:null;
  }
  function snapshot(symbol,at=now()){
    const x=depth.get(symbol), lag=at-(x?.cur.t||0);
    const book=x&&lag>=0&&lag<=5000?{ok:true,symbol,ts:x.cur.t,refPrice:x.cur.mid,
      topAskWalls:x.topAskWalls,topBidWalls:x.topBidWalls,bookFeed:'USD_M_DEPTH20_WS',bidLevels:x.cur.bids.length,askLevels:x.cur.asks.length}:null;
    const observation=liquidationObservation(symbol,at);
    const es=observation?observation.samples.filter(e=>at-e.ts<=300000):[];
    const liq=observation?{source:'USD_M_FORCE_ORDER_SAMPLE',count:es.length,
      shortsUsd:Math.round(es.filter(x=>x.side==='SHORT_LIQ').reduce((a,b)=>a+b.usd,0)),
      longsUsd:Math.round(es.filter(x=>x.side==='LONG_LIQ').reduce((a,b)=>a+b.usd,0)),
      lastAt:es.at(-1)?.ts||null}:null;
    return {book,liq};
  }
  function context(symbol,at=now()){
    if(!wanted.has(symbol)&&!tracked.has(symbol))return null;
    const frame=depth.get(symbol)?.cur;
    return {mode:'CONTEXT_ONLY',asOf:at,book:frame?bookContext(symbol,frame,at,'USD_M_DEPTH20_WS'):null,
      liquidations:(()=>{const o=liquidationObservation(symbol,at);return o?liquidationWindows(o.samples,o.connectedAt,at):null;})()};
  }
  return {update,snapshot,context,liquidationObservation,completedMinute,status:()=>({symbols:wanted.size,liquidationSymbols:tracked.size,depthConnected:states.depth.open,forceConnected:states.force.open}),
    close:()=>Object.keys(ROUTES).forEach(close)};
}
module.exports={createSurfMarketFeed,decodeDepth,decodeLiquidation,notableWalls};

'use strict';
const {bookContext,liquidationWindows}=require('../js/market/liquidity-context.js');
const BASE='wss://fstream.binance.com';
const ROUTES={depth:{route:'public',suffix:'@depth20@500ms'},force:{route:'market',suffix:'@forceOrder'}};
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
  if(d?.e!=='forceOrder'||!within(d.E,now,12000)||!within(o?.T,now,12000)||o.X!=='FILLED'||!['BUY','SELL'].includes(o.S))return null;
  const price=n(o.ap),qty=n(o.z);
  if(!positive(price)||!positive(qty)||!Number.isFinite(price*qty))return null;
  return {ts:o.T,side:o.S==='BUY'?'SHORT_LIQ':'LONG_LIQ',usd:price*qty,price,key:[o.T,o.S,price,qty].join('/')};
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
  let wanted=new Set(), depth=new Map(), events=new Map(), contextEvents=new Map();
  const close=(key)=>{
    const x=states[key],old=x.socket;x.socket=null;x.open=false;x.messageAt=0;x.connectedAt=0;
    if(old)try{old.close();}catch(_){}
    if(key==='depth')depth.clear();
    if(key==='force'){events.clear();contextEvents.clear();}
  };
  function receive(key,raw){
    let p;try{p=JSON.parse(raw);}catch{return;}
    const d=p?.data,s=key==='depth'?d?.s:d?.o?.s;
    if(!wanted.has(s)||p.stream!==s.toLowerCase()+ROUTES[key].suffix)return;
    const at=now();
    if(key==='depth'){
      const frame=decodeDepth(d,at),old=depth.get(s);
      if(!frame||(old&&frame.u<=old.cur.u))return;
      const recent=[...(old?.recent||[]).filter(x=>frame.t-x.t<=6000),frame].slice(-16);
      const anchor=[...recent].reverse().find(x=>frame.t-x.t>=1500);
      const topBidWalls=anchor?notableWalls(frame,anchor,'BID'):[],topAskWalls=anchor?notableWalls(frame,anchor,'ASK'):[];
      depth.set(s,{cur:frame,recent,topAskWalls,topBidWalls});
    } else {
      const e=decodeLiquidation(d,at);if(!e)return;
      const es=(events.get(s)||[]).filter(x=>at-x.ts<=300000);
      if(!es.some(x=>x.key===e.key))es.push(e);
      events.set(s,es.slice(-400));
      // Independent context retention; the existing execution snapshot stays unchanged.
      const history=(contextEvents.get(s)||[]).filter(x=>at-x.ts<=900000);
      if(!history.some(x=>x.key===e.key))history.push(e);
      contextEvents.set(s,history.slice(-1200));
    }
    states[key].messageAt=at;
  }
  function update(symbols){
    const list=[...new Set((symbols||[]).filter(valid))].slice(0,25).sort();
    const key=list.join(',');
    wanted=new Set(list);
    for(const [k,r] of Object.entries(ROUTES)){
      const x=states[k],at=now();
      if(x.key!==key){close(k);x.key=key;}
      if(k==='depth'&&x.socket&&x.messageAt&&at-x.messageAt>20000)close(k);
      if(!list.length||!factory||x.socket||at<x.retry)continue;
      x.retry=at+8000;
      try{
        const joined=list.map(s=>s.toLowerCase()+r.suffix).join('/');
        const ws=factory(BASE+'/'+r.route+'/stream?streams='+joined);
        x.socket=ws;
        ws.addEventListener('open',()=>{if(x.socket===ws){x.open=true;x.messageAt=now();x.connectedAt=x.messageAt;}});
        ws.addEventListener('message',e=>{if(x.socket===ws&&typeof e.data==='string')receive(k,e.data);});
        ws.addEventListener('error',()=>{if(x.socket===ws){close(k);x.retry=now()+30000;}});
        ws.addEventListener('close',()=>{if(x.socket===ws)close(k);});
      }catch(_){x.retry=at+30000;}
    }
  }
  function snapshot(symbol,at=now()){
    const x=depth.get(symbol), lag=at-(x?.cur.t||0);
    const book=x&&lag>=0&&lag<=5000?{ok:true,symbol,ts:x.cur.t,refPrice:x.cur.mid,
      topAskWalls:x.topAskWalls,topBidWalls:x.topBidWalls,bookFeed:'USD_M_DEPTH20_WS',bidLevels:x.cur.bids.length,askLevels:x.cur.asks.length}:null;
    const es=states.force.open?(events.get(symbol)||[]).filter(e=>e.ts<=at&&at-e.ts<=300000):[];
    const liq=states.force.open?{source:'USD_M_FORCE_ORDER_SAMPLE',count:es.length,
      shortsUsd:Math.round(es.filter(x=>x.side==='SHORT_LIQ').reduce((a,b)=>a+b.usd,0)),
      longsUsd:Math.round(es.filter(x=>x.side==='LONG_LIQ').reduce((a,b)=>a+b.usd,0)),
      lastAt:es.at(-1)?.ts||null}:null;
    return {book,liq};
  }
  function context(symbol,at=now()){
    if(!wanted.has(symbol))return null;
    const frame=depth.get(symbol)?.cur;
    return {mode:'CONTEXT_ONLY',asOf:at,book:frame?bookContext(symbol,frame,at,'USD_M_DEPTH20_WS'):null,
      liquidations:states.force.open?liquidationWindows(contextEvents.get(symbol),states.force.connectedAt,at):null};
  }
  return {update,snapshot,context,status:()=>({symbols:wanted.size,depthConnected:states.depth.open,forceConnected:states.force.open}),
    close:()=>Object.keys(ROUTES).forEach(close)};
}
module.exports={createSurfMarketFeed,decodeDepth,decodeLiquidation,notableWalls};

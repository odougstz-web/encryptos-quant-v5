'use strict';

// Context observed alongside Paper. No grade, order, routing, gate or plan is
// produced here. Raw eAssets fields are intentionally read before matrix
// aliases (which can fold 1m into 5m or replace an absent metric by zero).
const TF = Object.freeze({'1m':60,'5m':300,'15m':900});
const MAX_FRAME_AGE_MS = 120_000;
const MAX_SAMPLE_GAP_MS = 150_000;
const num = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const symbolOk = s => typeof s === 'string' && /^[A-Z0-9]{2,24}USDT$/.test(s);
const tfOk = tf => Object.hasOwn(TF, tf);
const range = value => Number.isInteger(value) && value >= 0 && value <= 5 ? value : null;
const str = (value, max) => typeof value === 'string' ? value.slice(0,max) : null;

function readCoin(raw, tf, ts) {
  const n = key => num(raw?.[key+':'+tf]);
  return {
    ts, range:range(n('range_level')), ema:n('ema_trend'), oi:n('oi_trend'), lsr:n('lsr_trend'),
    expBtc:n('exp_btc'), rsi:n('rsi'), tradeLevel:n('trades_level'),
    tradesPerMinute:num(raw?.['trades_minute:1m'])
  };
}

function createLiquidityContextObserver() {
  let frame = null;
  let current = new Map();
  let previous = new Map();

  function ingest(payload, nowMs = Date.now()) {
    const ts = payload?.ts;
    const raw = payload?.coins;
    const native = payload?.stagesSummary?.nativeTopOrder;
    if (payload?.schema !== 'encryptos.eassets.v2.matrix500' ||
        typeof payload.source !== 'string' || !payload.source.startsWith('CloudNeutral-') ||
        !Number.isSafeInteger(nowMs) || !Number.isSafeInteger(ts) ||
        ts > nowMs || nowMs-ts > MAX_FRAME_AGE_MS || !raw || !Array.isArray(native) ||
        (frame && ts<=frame.ts)) return false;
    const minute=Math.floor(ts/60_000);
    const sameSource=frame?.source===payload.source;
    previous = !sameSource ? new Map() : minute===frame.minute ? previous : current;
    frame = {ts,minute,source:payload.source};
    current = new Map();
    for (const symbol of new Set(native.slice(0,35))) {
      if (!symbolOk(symbol) || !Object.hasOwn(raw,symbol)) continue;
      current.set(symbol,Object.fromEntries(Object.keys(TF).map(tf=>[tf,readCoin(raw[symbol],tf,ts)])));
    }
    return true;
  }

  function observe({symbol,tf,side,nowMs=Date.now(),trigger,corridor}={}) {
    if (!symbolOk(symbol)||!tfOk(tf)||!['LONG','SHORT'].includes(side)||!Number.isSafeInteger(nowMs)) return null;
    const result={version:1,mode:'SHADOW_ONLY',symbol,tf,side,state:'UNAVAILABLE'};
    const a=current.get(symbol)?.[tf], b=previous.get(symbol)?.[tf];
    if (!a || nowMs<a.ts || nowMs-a.ts>MAX_FRAME_AGE_MS) return {...result,reason:'EASSETS_EXACT_FRAME_MISSING'};
    const sign=side==='LONG'?1:-1;
    const causal=Boolean(b && a.ts>b.ts && a.ts-b.ts<=MAX_SAMPLE_GAP_MS);
    const old=causal?b:null;
    const alignedNow=a.ema===null?null:sign*a.ema>0;
    const emaTurn=old?.ema==null||alignedNow===null?null:sign*old.ema<=0&&alignedNow;
    const rangeRelease=old?.range==null||a.range===null?null:old.range>=4&&a.range<=2;
    const flowKnown=[a.oi,a.lsr,a.expBtc,a.tradesPerMinute].every(Number.isFinite);
    // Rising total OI is participation on either side, not direction.
    // EXP/BTC and LSR give directional evidence; they do not identify a wallet.
    const flowSupports=flowKnown ? a.oi>0&&sign*a.expBtc>0&&sign*a.lsr<0&&a.tradesPerMinute>=753 : null;
    const barCloseSec=Math.floor(nowMs/1000/TF[tf])*TF[tf];
    const proven=trigger?.status==='PASS'&&trigger.source==='BINANCE_USDM'&&
      trigger.symbol===symbol&&trigger.side===side&&trigger.tf===tf&&
      trigger.triggerCloseSec===barCloseSec&&a.ts<=barCloseSec*1000+MAX_FRAME_AGE_MS&&
      ['E1','E2','E3'].includes(trigger.setup);
    const room=corridor?.status==='OBSERVED'&&corridor.sameContract===true&&
      Number.isFinite(corridor.roomRR)&&Number.isFinite(corridor.wallPrice)&&
      Number.isSafeInteger(corridor.bookAt)&&corridor.bookAt<=nowMs&&nowMs-corridor.bookAt<=75_000
      ? {state:'OBSERVED',roomRR:corridor.roomRR,wallPrice:corridor.wallPrice}: {state:'UNKNOWN'};
    const state=rangeRelease===true
      ? proven&&['E1','E3'].includes(trigger.setup)
        ? (flowSupports===true&&alignedNow===true?'RELEASE_WITH_SUPPORT':'RELEASE_MIXED_CONTEXT')
        : 'RANGE_DROPPED_WITHOUT_BREAKOUT_PROOF'
      : proven&&trigger.setup==='E2'?'DEFENDED_RETEST_CONTEXT'
        : a.range!==null&&a.range>=4?'COMPRESSED_WATCH':'CONTEXT_ONLY';
    return {...result,state,source:'EASSETS_SNAPSHOT',previous:old,observed:a,emaTurn,rangeRelease,
      flowSupports,setup:proven?trigger.setup:null,triggerCloseSec:proven?barCloseSec:null,room,
      triggerId:proven?str(trigger.eventId,220):null};
  }

  return Object.freeze({ingest,observe});
}
module.exports=Object.freeze({createLiquidityContextObserver});

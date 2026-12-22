const {test}=require('node:test'), a=require('node:assert/strict');
const {eventAt}=require('../js/strategy/wyckoff-candle-events');
const {inspectWatch,openWatch,gateAfterBe}=require('../cloud-worker/paper-reentry-watch');
const {structuralRisk}=require('../cloud-worker/paper-structural-risk');
const b=require('./fixtures/skyai-20261221-wyckoff-usdm-1m.json'), symbol='SKYAIUSDT';
const M=60000, ms=t=>Date.parse('2026-12-22T02:'+t+'Z');
function tape(now,price=null){
 const m=Math.floor(now/M)*M;
 const rows=b.filter(x=>x[0]<m).map(x=>({marketOpenTimeMs:x[0],marketCloseTimeMs:x[0]+M-1,marketObservedAtMs:x[0]+M,
 marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'1m',marketTransport:'BINANCE_USDM_PUBLIC_REST',
 open:x[1],high:x[2],low:x[3],close:x[4],volume:x[5]}));
 const next=b.find(x=>x[0]===m),p=price??next?.[1];
 if(p)rows.push({...rows.at(-1),marketOpenTimeMs:m,marketCloseTimeMs:m+M-1,marketObservedAtMs:now,
 marketTransport:'BINANCE_USDM_PUBLIC_WS',open:p,high:p,low:p,close:p});
 return rows;
}
const w={version:2,id:'study-first',symbol,side:'LONG',closedMs:ms('05:05'),floor:.0533452,level:.055362982236677516};
test('same chart detector recognizes UTAD and Spring from exact closed market rows, never a future candle',()=>{
 const rows=tape(ms('45:01')).slice(0,-1);
 const at=t=>rows.findIndex(x=>x.marketOpenTimeMs===ms(t));
 a.equal(eventAt(rows,at('31:00')).type,'UTAD');
 a.equal(eventAt(rows,at('44:00')).type,'SPRING');
 a.equal(eventAt(rows.slice(0,at('44:00')),at('44:00')),null);
});
test('SKYAI top entry at 23:35:24 no longer falls through the expired 30m watch',()=>{
 const now=ms('35:24'),rows=tape(now,.06523);
 a.equal(inspectWatch({...w,version:1},symbol,rows,now),null);
 const proof=inspectWatch(w,symbol,rows,now);
 a.equal(proof.status,'WAIT_FRESH_BREAK');a.equal(gateAfterBe({allowed:true},proof).allowed,false);
});
test('SKYAI earlier defended retest is eligible for structural sizing, but first wide pullback is not',()=>{
 const now=ms('29:10'), proof=inspectWatch(w,symbol,tape(now),now);
 a.equal(proof.status,'READY');a.equal(proof.route,'RELOAD_FUNDO_DEFENDIDO');
 a.equal(proof.defendedLow,.06137);a.ok(proof.structuralStop<proof.defendedLow);
 // Synthetic five-minute risk input only: reentry anchor comes from the
 // preceding exact one-minute replay; it is not a historic order.
 const riskRows=Array.from({length:45},()=>({marketSymbol:symbol,open:.063,close:.063,high:.064,low:.058}));
 const cfg={maxStopPct:3.5,leverage:15,adaptiveLeverageEnabled:true,riskBudgetRoePct:11};
 const r=structuralRisk({rows:riskRows,entry:proof.price,setup:'E3',cfg,reentry:proof});
 a.ok(r.ok);a.ok(r.stopDistPct<3.5);a.equal(r.anchor,proof.defendedLow);
 const early=inspectWatch(w,symbol,tape(ms('06:10')),ms('06:10'));
 a.equal(early.status,'READY');
 a.equal(structuralRisk({rows:riskRows,entry:early.price,setup:'E3',cfg,reentry:early}).reason,'PAPER_STOP_ESTRUTURAL_ACIMA_TETO');
});
test('following floor loss the next confirmed Spring is a NEW wave, not old-floor recovery',()=>{
 const second={...w,closedMs:ms('39:35'),floor:.06294695,level:.06532791843882912};
 const before=inspectWatch(second,symbol,tape(ms('43:01')),ms('43:01'));
 a.equal(before.status,'STRUCTURE_LOST');
 const fresh=inspectWatch(second,symbol,tape(ms('46:10')),ms('46:10'));
 a.equal(fresh.status,'READY');a.equal(fresh.newWave,true);a.equal(fresh.defendedLow,.0597);
 a.ok((fresh.price-fresh.structuralStop)/fresh.price*100>3.5);
});
test('new net-protected Paper partial may arm a watch even when residual stop is below entry',()=>{
 const pos={symbol,side:'LONG',source:'PAPER_CLOUD',surfPresetVersion:2,paperStructuralSurfVersion:2,beLocked:true,
 legacyPaperReceipt:{x:1},entry:.05528,stop:.05427,initialStop:.0533452,paperNetProtection:{source:'LIQ1_LEDGER_NET',price:.05427}};
 a.equal(openWatch(pos,{id:'p',closedAt:ms('05:05')},.05427,'STOP 0x0 / ESCADA').version,2);
 a.equal(openWatch({...pos,paperNetProtection:null},{id:'p',closedAt:ms('05:05')},.05427,'STOP 0x0 / ESCADA'),null);
});
test('closed chart evidence is descriptive for original candidates; missing higher frames stay unavailable',()=>{
 const {readWyckoffContext}=require('../cloud-worker/paper-reentry-watch');
 const now=ms('45:01'), rows=tape(now).slice(0,-1);
 const proof=readWyckoffContext({closedWindow:(s,tf)=>tf==='1m'?rows.slice(-44):[]},symbol,now);
 a.equal(proof.frames['1m'].last.type,'SPRING');
 a.equal(proof.frames['1m'].last.at,ms('45:00'));
 a.equal(proof.frames['5m'].status,'UNAVAILABLE');
 a.equal(proof.frames['15m'].status,'UNAVAILABLE');
});

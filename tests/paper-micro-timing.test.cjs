const {test}=require('node:test'),a=require('node:assert/strict');
const {declineEvidence,createMicroTiming}=require('../cloud-worker/paper-micro-timing');
const {openWatch,inspectWatch,gateAfterBe}=require('../cloud-worker/paper-reentry-watch');
const {structuralRisk}=require('../cloud-worker/paper-structural-risk');
const fixture=require('./fixtures/paper-20261222-micro-recovery-usdm.json');
const M=60000, time=s=>Date.parse(s), sky='SKYAIUSDT', bmt='BMTUSDT';
const toRows=(arr,symbol,now)=>arr.filter(b=>b[0]+M<=now).map(b=>({marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'1m',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:b[0],marketCloseTimeMs:b[0]+M-1,marketObservedAtMs:b[0]+M,open:b[1],high:b[2],low:b[3],close:b[4],volume:b[5],observedBuyQuote:b[6]}));
const stream=(arr,s)=>({closedWindow:(_,tf,n,t)=>tf==='1m'?toRows(arr,s,t).slice(-n):[]});
const at=(h,m,sec=10)=>time(`2026-12-22T${String(h+3).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}Z`);
test('historical extreme lower-low losers defer; first SKYAI and BMT winner remain clear',()=>{
 const check=(r,s,when,p)=>createMicroTiming().inspect({symbol:s,now:when,price:p,stream:stream(r,s)});
 a.equal(check(fixture.skyaiDrop,sky,at(4,6,32),.07823).state,'ARMED_DOWNSIDE');
 a.equal(check(fixture.powerDrop,'POWERUSDT',at(3,44,34),.14538).defer,true);
 a.equal(check(fixture.initDrop,'INITUSDT',at(7,0,34),0.17484).defer,true);
 a.equal(check(fixture.bmt,bmt,at(7,5,10),.01769).state,'CLEAR');
 a.equal(check(fixture.skyaiFirst,sky,time('2026-12-22T01:50:51Z'),.05528).state,'CLEAR');
});
test('armed decline stays waiting during unconfirmed recovery; no fake data gate without prior evidence',()=>{
 const timing=createMicroTiming(),s=stream(fixture.skyaiDrop,sky);
 a.equal(timing.inspect({symbol:sky,now:at(4,6,32),price:.07823,stream:s}).state,'ARMED_DOWNSIDE');
 a.equal(timing.inspect({symbol:sky,now:at(4,7,30),price:.0759,stream:s}).defer,true);
 a.equal(timing.inspect({symbol:sky,now:at(4,8,10),price:.0799,stream:s}).defer,true);
 a.equal(timing.inspect({symbol:sky,now:at(4,8,20),price:.078,stream:null}).state,'WAIT_USDM_1M');
 a.equal(createMicroTiming().inspect({symbol:sky,now:at(4,8,20),price:.078,stream:null}).defer,false);
});
test('hard stop can use a new causal sweep/reclaim after actual SKYAI 04:07 stop; initial risk cap is retained',()=>{
 const closed=at(4,7,1);
 const w=openWatch({symbol:sky,source:'PAPER_CLOUD',side:'LONG',legacyPaperReceipt:{kind:'legacy'},surfPresetVersion:2,paperStructuralSurfVersion:2,initialStop:.0774926418374,entry:.07823,stop:.0774926418374},{id:'PAPER_70ef4cc3569995db',closedAt:closed},.07734,'STOP LOSS');
 a.equal(w.kind,'HARD_STOP');
 const check=(now,px)=>{const t=Math.floor(now/M)*M;const rows=toRows(fixture.skyaiDrop,sky,now);rows.push({...rows.at(-1),marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+M-1,marketObservedAtMs:now,open:px,high:px,low:px,close:px});return inspectWatch(w,sky,rows,now)};
 a.equal(check(at(4,8,10),.07752).status,'WAIT_FRESH_BREAK');
 const got=check(at(4,9,10),.07753);
 a.equal(got.status,'READY');a.equal(got.route,'STOP_SWEEP_RECLAIM');a.equal(got.defendedLow,.07527);a.ok(got.structuralStop<got.defendedLow);
 a.equal(gateAfterBe({allowed:false},got).allowed,true);
 const rows=Array.from({length:45},()=>({marketSymbol:sky,open:.077,close:.077,high:.079,low:.075}));
 const plan=structuralRisk({rows,entry:.07753,setup:'E3',cfg:{maxStopPct:3.5,adaptiveLeverageEnabled:true,riskBudgetRoePct:11,leverage:15},reentry:got});
 a.equal(plan.ok,true);a.equal(plan.leverage,3);a.ok(plan.stopDistPct<=3.5);
 a.notEqual(check(at(4,9,20),.076).status,'READY');
});
test('BMT positive control can create a fresh recovery after its preceding hard stop, without waiting for prior entry',()=>{
 const w=openWatch({symbol:bmt,source:'PAPER_CLOUD',side:'LONG',legacyPaperReceipt:{kind:'legacy'},surfPresetVersion:2,paperStructuralSurfVersion:2,initialStop:.0177724292956,entry:.01826,stop:.0177724292956},{id:'prior-bmt',closedAt:at(6,44,48)},.0177,'STOP LOSS');
 a.equal(w.kind,'HARD_STOP');
 const now=at(6,56,10),t=Math.floor(now/M)*M,rows=toRows(fixture.bmt,bmt,now),px=.01779;
 rows.push({...rows.at(-1),marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+M-1,marketObservedAtMs:now,open:px,high:px,low:px,close:px});
 const got=inspectWatch(w,bmt,rows,now);
 a.equal(got.status,'READY');a.equal(got.defendedLow,.01721);a.ok(got.reclaimHigh<.01826);
 a.ok((px-got.structuralStop)/px<=.035);
});

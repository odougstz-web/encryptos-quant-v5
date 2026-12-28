'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parse,render,projectToday,createQueryPoller}=require('../cloud-worker/telegram-paper-dashboard');
const now=Date.UTC(2026,11,24,4,0);
const recent={ts:now-1000,cycle:17,version:'5.6.48',botActive:true,paused:false,paperLedger:{ready:true,migrationsReady:true,summary:{
 equityUsd:44,initialEquityUsd:44.19459765,paperSession:{id:'SESSION',brlPerUsd:5.6568},openCount:1,
 open:[{symbol:'SKYAIUSDT',entry:.1,stop:.09,side:'LONG',leverage:3,marginUsd:.44,remainingFraction:1}]}},
 activeConfig:{paperMarginPct:1,paperLossRoePct:50},scannedQueue:[{symbol:'SKYAIUSDT',score:84,tf:'5m',strategyKey:'E3',price:.101,verdict:'APPROVED',oiEff:9,lsrVal:.62}],
 paperPositionMarks:[{symbol:'SKYAIUSDT',side:'LONG',roePct:2,surfData:'USD_M_VERIFIED'}],todayClosed:[]};
test('commands and aliases only permit read-only known operations',()=>{
 assert.deepEqual(parse('/moeda SKYAI'),{command:'moeda',symbol:'SKYAIUSDT'});
 assert.deepEqual(parse('/analise@bot skyaiusdt'),{command:'moeda',symbol:'SKYAIUSDT'});
 assert.equal(parse('/close_all'),null);assert.equal(parse('/buy BTC'),null);assert.equal(parse('/moeda <x>'),null);
 assert.match(render(parse('/menu'),null,now),/\/radar/);
});
test('dashboard uses published freshness, canonical ledger and BRL without inventing fills',()=>{
 assert.match(render(parse('/radar'),recent,now),/QUALIFICADO · não é abertura/);
 assert.match(render(parse('/posicoes'),recent,now),/R\$ 2,49/);
 assert.match(render(parse('/status'),recent,now),/R\$ 250,00/);
 assert.match(render(parse('/posicoes'),{...recent,ts:now-90001},now),/indisponível/);
 assert.match(render(parse('/posicoes'),{...recent,paperLedger:{ready:false}},now),/Ledger indisponível/);
 assert.match(render(parse('/liquidez SKYAI'),recent,now),/ausência de eventos não significa ausência/);
 assert.match(render(parse('/moeda HOME'),recent,now),/Sem análise neste ciclo/);
});
test('Brasília today is filtered by session and actual closes; unknown result stays unknown',()=>{
 const positions={a:{status:'CLOSED',paperSessionId:'SESSION',symbol:'A',closedAt:now-1800000,closeRecord:{netUsd:1,reason:'SURF'}},
  b:{status:'CLOSED',paperSessionId:'OLD',symbol:'B',closedAt:now-1000,closeRecord:{netUsd:5}},
  c:{status:'CLOSED',paperSessionId:'SESSION',symbol:'C',closedAt:now-7200000,closeRecord:{netUsd:3}},
  d:{status:'CLOSED',paperSessionId:'SESSION',symbol:'D',closedAt:now-1000,closeRecord:{}}};
 const result=projectToday(positions,{id:'SESSION'},now);
 assert.deepEqual(result.map(x=>x.symbol),['D','A']);assert.equal(result[0].netUsd,null);
 assert.match(render(parse('/hoje'),{...recent,todayClosed:result},now),/resultado conhecido \(parcial\)/);
});
test('poll accepts only pinned private user, acknowledges updates before response, no command side effects',async()=>{
 const update=(id,chat,from,text,date=now/1000,type='private')=>({update_id:id,message:{date,text,chat:{id:chat,type},from:{id:from}}});
 const cases=[update(10,123,123,'/radar'),update(11,456,456,'/status'),update(12,123,456,'/posicoes'),update(13,123,123,'/close_all'),
  update(14,123,123,'/status',now/1000-300),update(15,123,123,'/hoje',now/1000,'group')];
 const calls=[];let first=true;
 const p=createQueryPoller({chatId:'123',now:()=>now,getSnapshot:()=>recent,request:async(method,payload)=>{
  calls.push({method,payload});if(method==='getUpdates'&&first){first=false;return {ok:true,result:cases};}return {ok:true,result:[]};
 }});
 await p.start();await p.poll();await p.poll();
 assert.equal(calls.filter(x=>x.method==='sendMessage').length,1);
 const send=calls.findIndex(x=>x.method==='sendMessage');assert.equal(calls[send].payload.chat_id,'123');
 assert.equal(calls[send-1].payload.offset,16);assert.equal(calls[0].payload.scope.chat_id,'123');
 assert.ok(!createQueryPoller({chatId:'-123',request:()=>{throw Error('not allowed')},getSnapshot:()=>recent}).enabled);
});
test('expanded dashboard: only session actual closures, no double count or unknown-as-zero',()=>{
 const {projectSessionHistory}=require('../cloud-worker/telegram-paper-dashboard');
 const s={id:'SESSION'};
 const rows={a:{status:'CLOSED',paperSessionId:'SESSION',symbol:'AUSDT',closedAt:now-1000,closeRecord:{netUsd:1,roePct:12,exit:2,history:{strategyKey:'E1',tf:'5m',entry:1,mfePct:12}}},
 b:{status:'CLOSED',paperSessionId:'SESSION',symbol:'BUSDT',closedAt:now-2000,closeRecord:{netUsd:-.2,history:{strategyKey:'E2'}}},
 c:{status:'CLOSED',paperSessionId:'SESSION',symbol:'CUSDT',closedAt:now-3000,closeRecord:{history:{strategyKey:'E3'}}},
 d:{status:'CLOSED',paperSessionId:'PREVIOUS',symbol:'DUSDT',closedAt:now-4000,closeRecord:{netUsd:100}}};
 const h=projectSessionHistory(rows,s);
 assert.equal(h.summary.n,3);assert.equal(h.summary.wins,1);assert.equal(h.summary.losses,1);assert.equal(h.summary.unknown,1);
 assert.equal(h.summary.netUsd,.8);assert.equal(h.rows[0].setup,'E1');
 assert.match(render(parse('/historico A'),{...recent,sessionHistory:h},now),/MFE 12,00%/);
 assert.doesNotMatch(render(parse('/historico A'),{...recent,sessionHistory:h},now),/BUSDT/);
 assert.match(render(parse('/performance'),{...recent,sessionHistory:h},now),/1 sem valor verificável/);
});
test('all commands respond from bounded snapshot, no invented macro, no orders',()=>{
 const {COMMANDS}=require('../cloud-worker/telegram-paper-dashboard');
 const context={...recent,timelinePanelContext:[{symbol:'SKYAIUSDT',asOf:now-1000,observedAt:now-1000,frames:{'1m':{liveStatus:'OBSERVED',liveEma:'POSITIVE',oiTrend:'UP',historicalSamples:10}}}],
  queryRisk:{accountRiskPct:.5},paperUsdmStream:{state:'RECEIVING',historyByTf:{'5m':{ready:34,target:34}}},agentLearning:{mode:'SHADOW_ONLY',samples:10,roles:[],cohorts:{}},sessionHistory:{rows:[],summary:{n:0,wins:0,losses:0,zeros:0,unknown:0,known:0,netUsd:0,bySetup:{}}}};
 for(const [c] of COMMANDS){
  const query=parse('/'+c+(['moeda','macro','liquidez','grafico'].includes(c)?' SKYAI':''));
  const body=render(query,context,now);assert.equal(typeof body,'string');assert.ok(body.length<4096,c);
 }
 assert.match(render(parse('/macro SKYAI'),context,now),/EMA ↑/);
 assert.match(render(parse('/risco'),context,now),/0,50%/);
 assert.match(render(parse('/motor'),context,now),/34\/34/);
 assert.match(render(parse('/ml'),context,now),/SHADOW_ONLY/);
 assert.match(render(parse('/grafico SKYAI'),context,now),/chart.html\?symbol=SKYAIUSDT/);
 assert.match(render(parse('/surf SKYAI'),context,now),/POSIÇÕES ABERTAS/);
});
test('keyboard is only private and bot health reports actual registration and delivery',async()=>{
 const calls=[];let first=true;
 const p=createQueryPoller({chatId:'7',now:()=>now,getSnapshot:()=>recent,request:async(method,payload)=>{
  calls.push({method,payload});if(method==='getUpdates'&&first){first=false;return {ok:true,result:[{update_id:5,message:{chat:{type:'private',id:7},from:{id:7},date:now/1000,text:'/menu'}}]};}
  return {ok:true,result:[]};
 }});
 await p.start();await p.poll();
 const sent=calls.find(x=>x.method==='sendMessage');assert.ok(sent.payload.reply_markup.keyboard.length>3);
 assert.equal(p.status().menu,'REGISTERED');assert.equal(p.status().lastReplyAt,now);assert.equal(p.status().replies,1);
 const e=createQueryPoller({chatId:'7',now:()=>now,getSnapshot:()=>recent,request:async()=>({ok:false,error_code:409})});await e.start();await e.poll();
 assert.equal(e.status().lastErrorCode,409);assert.equal(e.status().lastPollAt,null);assert.equal(e.status().menu,'REJECTED');
});

test('15m position report uses fresh canonical snapshot, BRL and verified matching marks',()=>{
 const {renderPositionReport}=require('../cloud-worker/telegram-paper-dashboard');
 const snap={...recent,paperPositionMarks:[{symbol:'SKYAIUSDT',side:'LONG',entry:.1,ts:now-1000,roePct:12.3,surfData:'USD_M_VERIFIED'}]};
 const r=renderPositionReport(snap,now);
 assert.match(r,/ATUALIZAÇÃO 15M/);assert.match(r,/ROE estimado \+12,30%/);assert.match(r,/stop \$0.09/);assert.match(r,/Saldo realizado R\$/);
 assert.doesNotMatch(renderPositionReport({...snap,paperPositionMarks:[{...snap.paperPositionMarks[0],entry:.2}]},now),/12,30/);
 assert.match(renderPositionReport({...snap,paperPositionMarks:[{...snap.paperPositionMarks[0],ts:now-91000}]},now),/ROE estimado indisponível/);
 assert.equal(renderPositionReport({...snap,ts:now-91000},now),null);
 assert.equal(renderPositionReport({...snap,paperLedger:{ready:false}},now),null);
 assert.match(renderPositionReport({...snap,paperLedger:{...snap.paperLedger,summary:{...snap.paperLedger.summary,open:[]}}},now),/Nenhuma posição aberta confirmada/);
});
test('15m reporter persists claim before sending, skips retry and stale data; private chat only',async()=>{
 const {createPositionReporter}=require('../cloud-worker/telegram-paper-dashboard');
 let at=now,slot=-1,available=false,fail=false,sends=0;
 const make=()=>createPositionReporter({chatId:'123',now:()=>at,getSnapshot:()=>available?{...recent,ts:at-1000}:null,
  claimSlot:async(s)=>{if(s<=slot)return false;slot=s;return true;},
  request:async(m,p)=>{assert.equal(m,'sendMessage');assert.equal(p.chat_id,'123');assert.equal(slot,Math.floor(at/900000));sends++;if(fail)throw Error('ambiguous');return {ok:true};}});
 const p=make();await p.tick();assert.equal(sends,0);
 available=true;await Promise.all([p.tick(),p.tick()]);assert.equal(sends,1);assert.equal(p.status().status,'SENT');
 const restarted=make();await restarted.tick();assert.equal(sends,1);
 at+=899999;await p.tick();assert.equal(sends,1);
 at++;fail=true;await p.tick();assert.equal(sends,2);assert.equal(p.status().status,'CLAIM_OR_DELIVERY_UNAVAILABLE');
 await make().tick();assert.equal(sends,2);
 at+=900000;fail=false;await p.tick();assert.equal(sends,3);
 p.stop();at+=900000;await p.tick();assert.equal(sends,3);
 const denied=createPositionReporter({chatId:'-123',getSnapshot:()=>recent,claimSlot:()=>{throw Error('no');},request:()=>{throw Error('no');}});
 await denied.tick();assert.equal(denied.enabled,false);
});
test('market pulse on /motor is read-only, fresh and explicitly shadow',()=>{
 const pulse={status:'OBSERVED',state:'ROTATION',observedAt:now-1000,observed:517,close20:3,close30:2,positivePct:21,topHigh:{symbol:'MAGMAUSDT',pct:146.79},openHigh150:0};
 const r=render(parse('/motor'),{...recent,paperMarketPulse:pulse},now);
 assert.match(r,/Rotação/);assert.match(r,/517 contratos/);assert.match(r,/SHADOW \(sem veto\)/);
 assert.match(render(parse('/motor'),{...recent,paperMarketPulse:{...pulse,observedAt:now-9*60000}},now),/dados indisponíveis ou desatualizados/);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseMonitor,projected,changes,createSymbolMonitor}=require('../cloud-worker/telegram-symbol-monitor');
const {parse,createQueryPoller,render}=require('../cloud-worker/telegram-paper-dashboard');
const at=Date.UTC(2026,11,31,15,0);
const panel=(symbol,now,transition=null)=>({symbol,observedAt:now-1000,phase:transition?'REVERSAL_CONTEXT_UP':'MONITORING',
 frames:{'1m':{liveStatus:'OBSERVED',emaTransition:transition?{at:transition}:null},
 '5m':{liveStatus:'OBSERVED',liveEma:'POSITIVE',relativeBtc:'UP',oiTrend:'UP',lsrTrend:'DOWN'},'15m':{liveStatus:'OBSERVED'}}});
function snap(now,monitors=['ENJUSDT','MAGMAUSDT'],transition=null){
 return {ts:now-500,timelineNativeContext:{status:'OBSERVED',sourceBatchMs:now-1000},timelinePanelContext:monitors.map(s=>panel(s,now,transition))};
}
const bars=(sym,tf,now,how='range')=>{
 const step={'5m':300000,'15m':900000,'1h':3600000}[tf]; if(!step)return [];
 const end=Math.floor(now/step)*step;
 return Array.from({length:20},(_,i)=>{
 const t=end-(20-i)*step;const close=how==='accepted'&&i>17?1.2:how==='invalid'&&i===19?.8:1;
 return {marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,marketObservedAtMs:t+step,open:close,close,high:close+.01,low:close-.01,volume:1};
 });
};
test('exact commands support natural text, aliases, multiple symbols and no trading commands',()=>{
 assert.deepEqual(parseMonitor('monitorar enjusdt on'),{command:'monitorar',symbol:'ENJUSDT',action:'on'});
 assert.deepEqual(parse('/monitorar@bot MAGMA off'),{command:'monitorar',symbol:'MAGMAUSDT',action:'off'});
 assert.deepEqual(parse('/monitorados'),{command:'monitorados'});
 for(const text of ['monitorar ENJ buy','monitorar ../ENJ on','/buy ENJ','monitorar ENJ on foo'])assert.equal(parse(text),null);
 assert.match(render(parse('/menu'),null,at),/monitorar ENJUSDT on/);
});
test('observations demand fresh panel source and verified closed bars, even outside ranked top5',()=>{
 const s=snap(at);const o=projected(s,'ENJUSDT',{closedWindow:(sym,tf,n,t)=>bars(sym,tf,t)},at);
 assert.equal(o.frames['5m'].event,'RANGE');assert.equal(o.flow.lsr,'DOWN');
 assert.equal(projected(s,'UNKNOWNUSDT',null,at),null);
 assert.equal(projected({...s,timelineNativeContext:{...s.timelineNativeContext,sourceBatchMs:at-46000}},'ENJUSDT',null,at),null);
 assert.deepEqual(projected(s,'ENJUSDT',{closedWindow:(sym,tf,n,t)=>bars('FAKEUSDT',tf,t)},at).frames,{});
});
test('structural transitions are fresh confirmed observations and deduplicate unchanged/old candles',()=>{
 const p={frames:{'5m':{at:at-300000,event:'RANGE'}}},b={frames:{'5m':{at:at,event:'ACCEPTED',close:1.2,high:1.01,low:.99}},flow:{}};
 assert.match(changes(p,b,at-1)[0],/Rompimento aceito/);
 assert.equal(changes(b,b,at-1).length,0);
 assert.equal(changes(p,b,at).length,0);
 const lost={...b,frames:{'5m':{...b.frames['5m'],at:at+300000,event:'INVALIDATION'}}};
 assert.match(changes(b,lost,at-1)[0],/Perda estrutural/);
});
test('multiple monitors persist across rotation, no historical event flood, OFF is isolated',async()=>{
 let now=at,stored=null,sends=[],mode='range',symbols=['ENJUSDT','MAGMAUSDT'];
 const make=()=>createSymbolMonitor({read:async()=>stored,write:async s=>{stored=JSON.parse(JSON.stringify(s));return true;},
 send:async s=>{sends.push(s);return {ok:true}},getSnapshot:()=>snap(now,symbols),getStream:()=>({closedWindow:(sym,tf,n,t)=>bars(sym,tf,t,mode)}),now:()=>now});
 let m=make();assert.match(await m.command(parse('monitorar ENJ on')),/ON/);assert.match(await m.command(parse('monitorar MAGMA on')),/ON/);
 await m.tick();assert.equal(sends.length,0);
 now+=300000;mode='accepted';await m.tick();assert.equal(sends.length,1);assert.match(sends[0],/ENJUSDT/);assert.match(sends[0],/MAGMAUSDT/);
 m=make();await m.tick();assert.equal(sends.length,1);
 assert.match(await m.command(parse('monitorar ENJ off')),/desligado/);assert.doesNotMatch(await m.command(parse('/monitorados')),/ENJUSDT ·/);
 now+=300000;mode='invalid';await m.tick();assert.equal(sends.length,2);assert.doesNotMatch(sends[1],/ENJUSDT/);assert.match(sends[1],/MAGMAUSDT/);
});
test('coverage loss is announced once; recovery is rebaselined; failed write never claims success',async()=>{
 let now=at,stored=null,visible=true,fail=false,sends=[];
 const make=()=>createSymbolMonitor({read:async()=>stored,write:async s=>{if(fail)return false;stored=JSON.parse(JSON.stringify(s));return true;},
 send:async s=>{sends.push(s);return {ok:true}},getSnapshot:()=>snap(now,visible?['ENJUSDT']:[]),now:()=>now});
 const m=make();await m.command(parse('monitorar ENJ on'));visible=false;now+=60000;await m.tick();now+=180000;await m.tick();await m.tick();
 assert.equal(sends.length,1);assert.match(sends[0],/Cobertura recente indisponível/);
 visible=true;now+=30000;await m.tick();assert.equal(sends.length,2);assert.match(sends[1],/restabelecida/);
 fail=true;assert.match(await m.command(parse('monitorar ENJ off')),/Não consegui confirmar/);assert.ok(stored.monitors.ENJUSDT);
});
test('only owner private chat can change watches through existing poller',async()=>{
 let count=0,first=true;const calls=[];const update=(id,chat,from,text,type='private')=>({update_id:id,message:{date:at/1000,text,chat:{id:chat,type},from:{id:from}}});
 const p=createQueryPoller({chatId:'123',now:()=>at,getSnapshot:()=>snap(at),monitor:{command:async q=>{count++;return q.symbol+' '+q.action;}},
 request:async(method,payload)=>{calls.push({method,payload});if(method==='getUpdates'&&first){first=false;return {ok:true,result:[update(1,123,123,'monitorar ENJ on'),update(2,123,456,'monitorar ENJ off'),update(3,456,456,'monitorar BTC on'),update(4,123,123,'monitorar MAGMA on','group')]};}return {ok:true,result:[]};}});
 await p.poll();assert.equal(count,1);assert.equal(calls.find(x=>x.method==='sendMessage').payload.text,'ENJUSDT on');
});

test('watch preferences encrypted at rest, authenticated across restarts',async()=>{
 const {encryptedMonitorStore}=require('../cloud-worker/telegram-symbol-monitor');
 let stored=null;
 const make=secret=>encryptedMonitorStore(secret,{read:async()=>stored,write:async v=>{stored=v;return true;}});
 const state={schema:1,monitors:{ENJUSDT:{enabledAt:at}}};
 assert.equal(await make('test-secret').read(),null);
 assert.equal(await make('test-secret').write(state),true);
 assert.doesNotMatch(JSON.stringify(stored),/ENJUSDT|test-secret/);
 assert.deepEqual(await make('test-secret').read(),state);
 await assert.rejects(make('wrong-secret').read());
 stored.tag=Buffer.alloc(16).toString('base64');await assert.rejects(make('test-secret').read());
});

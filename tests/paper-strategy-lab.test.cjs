'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Lab=require('../js/core/paper-strategy-lab-config');
const {projectLab,observePosition,entryObservations,higher,defended5}=require('../cloud-worker/paper-strategy-lab');
const {MS}=require('../cloud-worker/paper-fractal');
const NOW=Date.UTC(2026,11,23,20),symbol='RIVERUSDT';
function stream(gapTf){
 return {closedWindow(sym,tf,n,at){
  if(tf===gapTf)return [];
  const f=MS[tf],end=Math.floor(at/f)*f;
  return Array.from({length:10},(_,i)=>({marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,
    marketOpenTimeMs:end-(10-i)*f,marketCloseTimeMs:end-(9-i)*f-1,marketObservedAtMs:end-(9-i)*f,
    open:100+i,high:103+i,low:99+i,close:101+i,volume:10}));
 }};
}
const position={id:'P1',symbol,side:'LONG',entry:100,status:'OPEN',source:'PAPER_CLOUD'};
const watch={id:'P1',symbol,entry:100,side:'LONG',openedSec:(NOW-3*MS['1h'])/1000,stop:99,partialStage:2,qtyInitial:100,qtyOpen:50,lastPrice:111,lastTickSec:NOW/1000,mfePct:15};
test('original by default and no operational properties in revision contract',()=>{
  assert.equal(Lab.normalize(null).settings.mode,'ORIGINAL');
  assert.equal(Lab.normalize({schema:2,settings:{mode:'SHADOW'}}).settings.mode,'ORIGINAL');
  const cfg=Lab.revise(null,{mode:'SHADOW',runnerPct:80,min1h:0,min4h:99,reclaimCloses:2,stop:0,paused:false},'RIVER',NOW).config;
  assert.deepEqual(cfg.settings,{mode:'SHADOW',runnerPct:50,min1h:1,min4h:4,reclaimCloses:2,entryObserve:true,reentryObserve:true});
  assert.ok(!('stop' in cfg.settings));assert.ok(!('paused' in cfg.settings));
  assert.equal(cfg.history[0].revision,'original');
  assert.equal(Lab.revise(cfg,cfg.settings,'same',NOW+1).changed,false);
});
test('restore is a new revision, six prior revisions bounded, unknown modes fail closed',()=>{
 let c=Lab.normalize(null);
 for(let i=0;i<8;i++)c=Lab.revise(c,{mode:'SHADOW',runnerPct:10+i},'study',NOW+i).config;
 assert.equal(c.history.length,6);
 const restored=Lab.revise(c,c.history[0].settings,'rollback',NOW+10).config;
 assert.notEqual(restored.revision,c.history[0].revision);
 assert.deepEqual(restored.settings,c.history[0].settings);
 assert.equal(restored.history[0].revision,c.revision);
 assert.equal(Lab.settings({mode:'REAL'}).mode,'ORIGINAL');
});
test('original mode never requests market data or mutates ledger',()=>{
 const frozen=Object.freeze({...watch}),p=Object.freeze({...position});
 const out=projectLab(null,{[symbol]:frozen},{P1:p},[],{closedWindow(){throw Error('unexpected');}},NOW);
 assert.equal(out.mode,'ORIGINAL');assert.equal(out.authority,'SHADOW_ONLY');assert.deepEqual(out.positions,[]);
});
test('runner split and fresh macro promotion reflect adjustable fields, original stop unchanged',()=>{
 const a=observePosition(Object.freeze({...watch}),Object.freeze({...position}),stream(),Lab.settings({runnerPct:25,min1h:2,min4h:2}),NOW);
 assert.equal(a.candidateTf,'1h');assert.deepEqual(a.split,{runnerPct:25,tacticalPct:25});assert.equal(a.actualStop,99);
 assert.ok(Math.abs(a.givebackSpotPct-4)<1e-9);
 const b=observePosition(watch,position,stream(),Lab.settings({runnerPct:10,min1h:4,min4h:2}),NOW);
 assert.equal(b.candidateTf,'15m');assert.deepEqual(b.split,{runnerPct:10,tacticalPct:40});
 const c=observePosition({...watch,openedSec:(NOW-4*MS['4h'])/1000},position,stream(),Lab.settings({min1h:2,min4h:2}),NOW);
 assert.equal(c.candidateTf,'4h');
 assert.equal(observePosition(watch,{...position,status:'CLOSED'},stream(),Lab.DEFAULT,NOW),null);
 assert.equal(observePosition(watch,{...position,symbol:'OTHER'},stream(),Lab.DEFAULT,NOW),null);
});
test('gapped or future bars are unavailable, not falsely positive decisions',()=>{
 const cfg=Lab.revise(null,{...Lab.DEFAULT,mode:'SHADOW'},'test',NOW-10).config;
 const out=projectLab(cfg,{[symbol]:watch},{P1:position},[],stream('4h'),NOW);
 assert.equal(out.revision,cfg.revision);assert.equal(out.positions[0].status,'DATA_PARTIAL');assert.deepEqual(out.positions[0].missing,['4h']);
 const future={closedWindow:(...a)=>stream().closedWindow(...a).map(x=>({...x,marketObservedAtMs:NOW+1}))};
 const y=observePosition(watch,position,future,Lab.DEFAULT,NOW);
 assert.equal(y.status,'DATA_PARTIAL');assert.equal(y.defended,null);
});
test('entry gaps only on confirmed ledger entries and settings independently turn observation off',()=>{
 const e={symbol,signalId:'s',entryJournal:{ledgerConfirmed:true,paperEntryContext:{microAcceptance:{state:'SEM_CONFIRMACAO_1M'},box:{state:'NO_CROSS'}}},structureAudit:{hardStopRecovery:{kind:'HARD_STOP',route:'STOP_SWEEP_RECLAIM'}}};
 assert.deepEqual(entryObservations([e],Lab.DEFAULT)[0].flags,['ENTRY_MICRO_UNCONFIRMED','REENTRY_AFTER_STOP','REENTRY_STRUCTURE_UNCONFIRMED']);
 assert.deepEqual(entryObservations([{...e,entryJournal:{...e.entryJournal,ledgerConfirmed:false}}],Lab.DEFAULT),[]);
 assert.deepEqual(entryObservations([e],Lab.settings({entryObserve:false,reentryObserve:false})),[]);
});
test('isolated Firebase ETag read and conditional write never touch operational root',async()=>{
 const calls=[],window={};
 const ctx={window,URL,AbortController,setTimeout,clearTimeout,fetch:async(url,opt)=>{
   calls.push({url:String(url),opt});return {ok:opt.method!=='PUT',status:opt.method==='PUT'?412:200,headers:{get:()=>'"rev"'},json:async()=>null};
 }};
 vm.runInNewContext(fs.readFileSync('js/core/desk-cloud-client.js','utf8'),ctx);
 const c=window.createDeskCloudClient(()=>({}), 'https://test.firebaseio.com');
 const r=await c.readLab();assert.equal(r.etag,'"rev"');assert.equal(r.ok,true);
 const w=await c.replaceLab({schema:1},r.etag);assert.equal(w.status,412);
 assert.ok(calls.every(x=>x.url.endsWith('/telegram_cloud_config/strategyLab.json')));
 assert.equal(calls[0].opt.headers['X-Firebase-ETag'],'true');assert.equal(calls[1].opt.headers['If-Match'],'"rev"');
 assert.equal((await c.replaceLab({},null)).ok,false);assert.equal(calls.length,2);
});
test('Desk exposes revisions and uses a distinct save path; worker projection follows decisions',()=>{
 const html=fs.readFileSync('desk.html','utf8'),worker=fs.readFileSync('cloud-worker/telegram-top3-notifier.js','utf8');
 for(const id of ['labMode','labRunner','labMin1h','labMin4h','labReclaim','btnLabSave','btnLabRestore','labReceipt'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/delete writeCfg\.strategyLab/);assert.match(html,/data-cfg-pane="lab"/);
 assert.ok(worker.indexOf('strategyLab=projectLab(')>worker.indexOf('await drainPaperEntryNotices('));
});

test('actual UI editor saves only after explicit Save and rollback remains a draft until saved',async()=>{
 const elements=new Map();
 function make(){return {value:'',checked:false,disabled:false,textContent:'',children:[],className:'',checkValidity:()=>true,reportValidity(){},replaceChildren(){this.children=[];},appendChild(d){this.children.push(d);}};}
 const document={getElementById(id){if(!elements.has(id))elements.set(id,make());return elements.get(id);},createElement:make};
 const window={EncryptosStrategyLab:Lab};
 let remote=null,version=0,writes=0,receipt=null;
 const client={readLab:async()=>({ok:true,etag:'r'+version,data:remote}),replaceLab:async(next,etag)=>{
   assert.equal(etag,'r'+version);remote=next;version++;writes++;return {ok:true,status:200};}};
 vm.runInNewContext(fs.readFileSync('js/ui/paper-strategy-lab-ui.js','utf8'),{window,document,Date});
 const ui=window.createPaperStrategyLabUI(client,()=>({strategyLab:receipt}),()=>false);
 await ui.load();const e=id=>document.getElementById(id);
 assert.equal(e('labMode').value,'ORIGINAL');assert.equal(writes,0);
 e('labMode').value='SHADOW';e('labRunner').value='25';e('labNote').value='RIVER';
 await e('btnLabSave').onclick();assert.equal(writes,1);assert.equal(remote.settings.mode,'SHADOW');assert.match(e('labSaveStatus').textContent,/confirmada/);
 receipt={revision:remote.revision,settings:remote.settings,mode:'SHADOW',observedAt:Date.now(),observed:1,eligible:1,positions:[{symbol,actualTf:'15m',candidateTf:'1h',status:'TRACKING',split:{runnerPct:25,tacticalPct:25}}],entries:[]};
 ui.renderReceipt();assert.match(e('labReceipt').textContent,/Worker confirmou/);assert.match(e('labObservations').children[1].textContent,/runner 25.0%/);
 e('btnLabRestore').onclick();assert.equal(writes,1);assert.equal(e('labMode').value,'ORIGINAL');
 // allow a second distinct millisecond revision
 await e('btnLabSave').onclick();assert.equal(writes,2);assert.equal(remote.settings.mode,'ORIGINAL');
 assert.equal(remote.history[0].settings.mode,'SHADOW');
 receipt={...receipt,observedAt:Date.now()};ui.renderReceipt();assert.match(e('labReceipt').textContent,/Aguardando recibo/);
});

test('recent defended 5m floor is usable only after reclaim and requires configured closed 15m losses',()=>{
 const rows=stream();const fixture={closedWindow(sym,tf,n,now){
  if(tf==='5m'){
   const lows=[103,103,103,101,102,103,106,106,104,105,106,107,108,107,105,103,102,102];
   return lows.map((l,i)=>{const start=NOW-(lows.length-i)*MS['5m'];return {marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,marketOpenTimeMs:start,marketCloseTimeMs:start+MS['5m']-1,marketObservedAtMs:start+MS['5m'],open:l+1,close:l+1,low:l,high:l+2};});
  }
  const base=rows.closedWindow(sym,tf,n,now);
  if(tf==='15m'){base[8]={...base[8],open:105,close:105,low:104,high:106};base[9]={...base[9],open:105,close:103,low:102,high:106};}
  if(tf==='1h')base[9]={...base[9],open:102,close:102,low:101,high:103};
  return base;
 }};
 const p={...watch,openedSec:(NOW-2*MS['1h'])/1000};
 const a=observePosition(p,position,fixture,Lab.settings({reclaimCloses:1}),NOW);
 assert.equal(a.status,'FAILED_RECLAIM');assert.equal(a.defended.price,104);
 const b=observePosition(p,position,fixture,Lab.settings({reclaimCloses:2}),NOW);
 assert.equal(b.status,'TRACKING');
 assert.equal(defended5(fixture.closedWindow(symbol,'5m',18,NOW),100,NOW-2*MS['1h'],NOW-45*MS['1m']),null);
});

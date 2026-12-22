const {test}=require('node:test'),a=require('node:assert/strict');
const ui=require('../js/ui/desk-positions');
const T=1800000000000;
const open={symbol:'SKYAIUSDT',side:'LONG',entry:.05,source:'PAPER_CLOUD',status:'OPEN'};
const context={symbol:'SKYAIUSDT',mode:'CONTEXT_ONLY',asOf:T-1,observedAt:T-1000,phase:'REVERSAL_CONTEXT_UP',frames:{
 '1m':{liveStatus:'OBSERVED',liveEma:'POSITIVE',rangeLevel:0,rangeTransition:{from:5,to:0},emaTransition:{from:'NEGATIVE',to:'POSITIVE'},oiTrend:'UP',lsrTrend:'DOWN',relativeBtc:'UP',activity:'FLAT',historicalSamples:100},
 '5m':{liveStatus:'OBSERVED',liveEma:'NEGATIVE',rangeLevel:5},'4h':{historicalSamples:18},'1D':{liveStatus:'OBSERVED',liveEma:'NEUTRAL'}
}};
test('positions show eight timeline cells with validated live states and independent historical coverage',()=>{
 const r=ui.model({open:[open]},null,T,[],[context]).cloud[0];
 const h=ui.rowHtml(r,{price:String,expanded:new Set(['timeline|'+r.id])});
 a.equal((h.match(/class="dp-tl-tile"/g)||[]).length,8);
 a.match(h,/R5→R0/);a.match(h,/Vermelho → Verde/);a.match(h,/OI ↑ · Δ OI — · LSR ↓/);
 a.match(h,/Histórico 100\/600/);a.match(h,/Histórico 18\/600/);a.match(h,/data-ema="NEUTRAL"/);
 a.match(h,/class="dp-tl-detail" open/);a.match(h,/contexto, não sinal/);
});
test('stale observed context, absent source, wrong symbol and closed rows do not show live EMA',()=>{
 const render=(arr,now=T)=>ui.rowHtml(ui.model({open:[open]},null,now,[],arr).cloud[0],{price:String});
 a.match(render([context],T+120001),/Contexto aguardando dados/);
 a.doesNotMatch(render([{...context,observedAt:T-121000}]),/data-ema="POSITIVE"/);
 a.match(render([{...context,symbol:'OTHERUSDT'}]),/Contexto aguardando dados/);
 a.doesNotMatch(ui.rowHtml({...open,closed:true,closedAt:T,stage:null,roe:null,mfe:null}, {price:String}),/dp-timeline/);
});
test('Super Panel uses published context for exactly the displayed symbol and falls back to older worker Top5',()=>{
 const base={ts:T,timelineTop5Context:[context]};
 a.equal(ui.workerTimelineContext(base,context.symbol,T),context);
 a.equal(ui.workerTimelineContext(base,'OTHERUSDT',T),null);
 a.equal(ui.workerTimelineContext(base,context.symbol,T+120001),null);
 const panel={...context,phase:'MONITORING'};
 a.equal(ui.workerTimelineContext({...base,timelinePanelContext:[panel]},context.symbol,T),panel);
 a.equal(ui.workerTimelineContext({...base,timelinePanelContext:[{...panel,asOf:T+1}]},context.symbol,T),context);
});
test('both Top10 and Top5 have independent Timeline controls with no extra ranking or submission',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const code=fs.readFileSync(path.join(__dirname,'../js/ui/super-ensemble-panel.js'),'utf8');
 a.match(code,/timelineSlot\(c.symbol,'top10'\)/);
 a.match(code,/timelineSlot\(it.symbol,'top5'\)/);
 a.match(code,/slot.onclick=function\(ev\)\{ev.stopPropagation\(\);\}/);
 a.match(code,/timelineExpanded.add\(slot.dataset.seTimelineKey\)/);
 const view=ui.timelineView(context,T);
 const h=ui.timelineHtml({id:'top5|'+context.symbol,symbol:context.symbol,timeline:view},new Set());
 a.equal((h.match(/class="dp-tl-tile"/g)||[]).length,8);
 a.doesNotMatch(h,/data-dp-close|Comprar|Vender/);
});

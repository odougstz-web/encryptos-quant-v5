// node scripts/system1-session.cjs [events.json]
// Replay isolado do executor de 15/12. Entradas já auditadas, preços observados em ordem.
// [{ms,type:"order",order:{symbol,side,tf,entry,stop,liq1,liq2,target,leverage,beTriggerPct,oiTrend}},
//  {ms,type:"price",symbol,price}]. Não infere ticks a partir de OHLC.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const sha = 'e81783be4e9e8123038a87228d1cab099b9a0b1c';
const path = 'js/core/paperbot-telegram-live.js';
const src = execFileSync('git',['show',sha+':'+path],{encoding:'utf8'});

function run(events) {
  assert(Array.isArray(events) && events.length);
  let now=events[0].ms, socket;
  const store=new Map();
  const ctx=vm.createContext({
    Date:class extends Date {
      static now(){return now}
      constructor(...args){super(...(args.length?args:[now]))}
    },
    document:{readyState:'loading',addEventListener(){},getElementById(){return null}},
    WebSocket:class {
      constructor(){this.readyState=1;socket=this}
      close(){this.readyState=3}
    },
    localStorage:{getItem:key=>store.get(key),setItem:(key,val)=>store.set(key,val)},
    showToast(){},dispatchEvent(){},CustomEvent:class {}
  });
  ctx.window=ctx;
  vm.runInContext(src,ctx,{filename:path,timeout:3000});
  const api=ctx.EncryptosPaperTelegram;
  const state=api.getState();
  const trace=[];
  for(const event of events){
    assert(Number.isSafeInteger(event.ms) && event.ms>1e12 && event.ms>=now,'Tempo inválido');
    now=event.ms;
    if(event.type==='order'){
      const o=event.order;
      assert(/^[A-Z0-9]+USDT$/.test(o.symbol) && o.side==='LONG' && o.tf);
      assert([o.stop,o.entry,o.liq1,o.liq2,o.target,o.leverage,o.beTriggerPct]
        .every(n=>Number.isFinite(n)&&n>0) && Number.isFinite(o.oiTrend));
      assert(o.stop<o.entry && o.entry<o.liq1 && o.liq1<o.liq2 && o.liq2<o.target);
      const result=api.openPaperPosition(o,{manual:false,source:'Offline'});
      trace.push({ms:now,symbol:o.symbol,accepted:result.ok,reason:result.reason,id:result.position?.id});
    }else{
      assert(event.type==='price' && Number.isFinite(event.price) && event.price>0);
      const pos=state.openPositions.find(p=>p.symbol===event.symbol);
      if(!pos) continue;
      assert(socket?.readyState===1);
      socket.onmessage({data:JSON.stringify({data:{s:event.symbol,c:event.price}})});
      assert.equal(pos.lastPrice,event.price);
      trace.push({ms:now,symbol:event.symbol,price:event.price,stop:pos.stop,
        closed:!state.openPositions.includes(pos),remaining:state.openPositions.includes(pos)?pos.qtyOpen:0});
    }
  }
  return {sha,trace,journal:state.journal,open:state.openPositions,equity:state.equity};
}

if(require.main===module){
  if(process.argv[2]){
    console.log(JSON.stringify(run(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))),null,2));
  }else{
    const ms=1797300000000, symbol='TESTUSDT';
    const open={ms,type:'order',order:{symbol,entry:100,stop:98,liq1:103,liq2:106,
      target:110,side:'LONG',tf:'15m',leverage:10,beTriggerPct:12,oiTrend:10}};
    const prices=(...list)=>list.map((price,i)=>({ms:ms+1000*(i+1),symbol,type:'price',price}));
    const smooth=run([open,...prices(103,106,110)]);
    const gap=run([open,...prices(110),{...open,ms:ms+840000}]);
    assert.equal(smooth.journal.length,1);
    assert.equal(gap.journal.length,1);
    assert(smooth.journal[0].netUsd<gap.journal[0].netUsd);
    assert.equal(gap.trace.at(-1).reason,'Cooldown ativo');
    assert.equal(run([open,...prices(97)]).journal[0].exit,97);
    assert.equal(run([open,...prices(103)]).open.length,1);
    assert.throws(()=>run([open,...prices(103),open]));
    console.log('OK: parciais, salto de preço, cooldown, stop, posição aberta e ordem temporal');
  }
}
module.exports={run};

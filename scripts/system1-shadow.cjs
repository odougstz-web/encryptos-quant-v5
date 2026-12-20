// node scripts/system1-shadow.cjs [stream.ndjson]
// Um evento por linha. Snapshot: {type:"snapshot",asOfMs,coins,klines,tf,options}.
// Tick: {type:"price",ms,symbol,price}. Ordem temporal obrigatória.
// O painel é reconstruído por lote. Executor, conta e cooldown persistem na simulação.
const {fixture,replay,legacy}=require('./system1-replay.cjs');
const {run}=require('./system1-session.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const readline=require('node:readline');

async function simulate(stream){
  let last=0, batches=0;
  const sent=new Map(), events=[], skipped=[];
  for await (const line of stream){
    if(!line.trim()) continue;
    const event=JSON.parse(line);
    const at=event.type==='snapshot'?event.asOfMs:event.ms;
    assert(Number.isSafeInteger(at)&&at>=last);
    last=at;
    if(event.type==='price'){
      events.push(event);
      continue;
    }
    assert.equal(event.type,'snapshot');
    assert(!event.config,'O contrato moderno de configuração não se aplica a 15/12');
    const orders=[];
    const result=await replay(legacy,event,o=>orders.push(o));
    assert.equal(result.missing.length,0,'Dados ausentes em '+result.missing.join(','));
    batches++;
    for(const order of orders){
      if(sent.has(order.symbol)&&at-sent.get(order.symbol)<2700000){
        skipped.push({ms:at,symbol:order.symbol,reason:'panel_cooldown'});
        continue;
      }
      sent.set(order.symbol,at);
      events.push({type:'order',ms:at,order});
    }
  }
  assert(batches>0,'Nenhum lote informado');
  return {batches,skipped,account:events.length?run(events):null};
}

async function main(){
  if(process.argv[2]){
    const lines=readline.createInterface({input:fs.createReadStream(process.argv[2]),crlfDelay:Infinity});
    console.log(JSON.stringify(await simulate(lines),null,2));
    return;
  }
  const s={...fixture(),type:'snapshot',tf:'15m'};
  const ticks=Object.keys(s.coins).map(symbol=>({type:'price',ms:s.asOfMs+1000,symbol,price:110}));
  const result=await simulate([s,...ticks,{...s,asOfMs:s.asOfMs+2000}].map(e=>JSON.stringify(e)));
  const {trace,journal,open}=result.account;
  assert.equal(trace.filter(e=>e.accepted).length,3);
  assert.equal(trace.filter(e=>e.accepted===false).length,1);
  assert.equal(journal.length,3);
  assert.equal(open.length,0);
  assert.equal(result.skipped.length,4);
  console.log('OK: painel 15m, três aberturas, limite do turno, três saídas e cooldown');
}
main().catch(e=>{console.error(e);process.exitCode=1});

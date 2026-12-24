'use strict';

// Twelve independent online logistic regressions per endpoint and setup/TF.
// Only the verified v1.4 entry snapshot is used. No order or veto API.
const {buildRows}=require('./ml-paper-cohort');
const {observeDecision}=require('./paper-agent-context');
const TARGETS=['profit','liq1','surf'];
const ROLES=[
  ['Regime BTC e funding',[12,5,15]],
  ['Posicionamento LSR',[1,0,11],['nativeLsrDelta']],
  ['Entrada de OI e fluxo',[0,4,14],['nativeOiDelta','liqBias']],
  ['Rota e caixa',[2,6,7,9],['above','returned','resume','phase']],
  ['Força relativa',[5,10,12]],
  ['Espaço para liquidez',[13,9,8],['room','liqBias','liqCoverage','liqAccepted']],
  ['Risco e alavancagem',[9,15,11],['stop','lev']],
  ['Proteção e pavio',[8,6,9],['breakeven','above']],
  ['Atividade HFT',[3,14,4],['speed']],
  ['Agressão e retomada',[4,6,8],['buy','resume']],
  ['LTB e continuidade',[7,10,15],['ltb','above','returned']],
  ['Conjunto Vec16',Array.from({length:16},(_,i)=>i),['above','returned','resume','phase','buy']]
].map(([name,indices,extra=[]],i)=>({id:'A'+(i+1),name,indices,extra}));
const dim=['OI','LSR','range','TPS','CVD','força BTC','varredura','saída da caixa','pavio',
  'distância da base','expansão','RSI','regime','liquidez','volume','EMA'];
const labels={above:'fechos acima',returned:'devolução',resume:'retomada',phase:'fase',
  room:'distância ao teto',stop:'distância do stop',lev:'alavancagem',breakeven:'proteção',
  speed:'atividade',buy:'agressão',ltb:'LTB',nativeLsrDelta:'Δ LSR USD-M',nativeOiDelta:'Δ OI USD-M',liqBias:'liquidações observadas',liqCoverage:'cobertura amostral',liqAccepted:'aceitação da região'};
const fixed=v=>Number(v.toFixed(5));
const scale=(v,f)=>Number.isFinite(v)?Math.tanh(v/f):null;
const schema='paper.agents.v1';
function inputs(row){
  const c=row.context, b=c?.box, liquid=c?.liquidationWave;
  const known=liquid?.version===1&&liquid.mode==='CONTEXT_ONLY'&&liquid.asOfMs===(row.entryMs??row.asOfMs);
  const coverage=known?liquid.coverage?.find(x=>x.minutes===5)?.coverageSec:null;
  const observed=known&&liquid.source==='USD_M_FORCE_ORDER_SAMPLE'&&Number.isFinite(coverage)&&coverage>0;
  const short=observed?liquid.nearShortUsd:null,long=observed?liquid.nearLongUsd:null;
  const units=known?liquid.positioning?.native:null;
  const extras={
    nativeOiDelta:scale(units?.oiDeltaPct,3),nativeLsrDelta:scale(units?.lsrDeltaPct,3),
    liqBias:Number.isFinite(short)&&Number.isFinite(long)&&short+long>0?(short-long)/(short+long):null,
    liqCoverage:observed?Math.min(1,coverage/300):null,
    liqAccepted:observed&&liquid.regions?.length?Number(liquid.accepted===true):null,
    above:Number.isInteger(b?.count)?b.count/5:null,
    returned:b && b.state!=='WARMUP'?Number(b.state==='RETURNED'):null,
    resume:c?.sweep && c.sweep.stage!=='WARMUP'?Number(c.route==='RECLAIM'):null,
    phase:/^F[1-6]$/.test(c?.phase)?Number(c.phase[1])/6:null,
    room:c?.close>0 && b?.ceiling>0?scale(b.ceiling/c.close-1,.03):null,
    stop:scale(c?.stopPct,3),lev:scale(c?.leverage,10),breakeven:scale(c?.bePct,2),
    speed:scale(c?.tps,3),buy:Number.isFinite(c?.buyShare)?2*c.buyShare-1:null,
    ltb:typeof c?.ltb==='boolean'?Number(c.ltb):null
  };
  return ROLES.map(role=>{
    const x=role.indices.map(i=>row.vec16[i]);
    // Missing context has its own indicator. No inferred negative book or flow.
    for(const key of role.extra){
      const v=extras[key], ok=Number.isFinite(v)&&Math.abs(v)<=1;
      x.push(ok?v:0,ok?1:0);
    }
    return x;
  });
}
function newHead(){
  return {n:0,yes:0,recent:[],weights:ROLES.map(r=>Array(r.indices.length+2*r.extra.length+1).fill(0))};
}
function predict(w,x){
  let z=w[0];
  for(let j=0;j<x.length;j++)z+=x[j]*w[j+1];
  return 1/(1+Math.exp(-z));
}
function baseline(h){return (h.yes+1)/(h.n+2);}
function warm(h){return h.yes>=5 && h.n-h.yes>=5;}
function update(h,xs,y,forecast){
  if(forecast){
    h.recent.push({y,errors:forecast.map(p=>(p-y)**2)});
    if(h.recent.length>60)h.recent.shift();
  }
  // One bounded step per closed position. Small constant step for adaptation.
  h.weights.forEach((w,i)=>{
    const x=xs[i], error=y-predict(w,x);
    w[0]+=0.14*error;
    const rate=.14/Math.sqrt(x.length);
    for(let j=0;j<x.length;j++)w[j+1]=.999*w[j+1]+rate*error*x[j];
  });
  h.n++;
  h.yes+=y;
}
function report(h){
  const n=h.recent.length, positives=h.recent.reduce((s,r)=>s+r.y,0);
  const loss=i=>n?fixed(h.recent.reduce((s,r)=>s+r.errors[i],0)/n):null;
  const base=loss(12);
  const adequate=n>=30 && positives>=5 && n-positives>=5;
  return {n:h.n,yes:h.yes,tested:n,base,agents:ROLES.map((role,i)=>{
    const brier=loss(i);
    const status=!adequate?'COLLECTING':brier<base?'BETTER':'REVIEW';
    return {id:role.id,brier,status};
  })};
}
function fit(rows){
  const heads=Object.fromEntries(TARGETS.map(k=>[k,newHead()]));
  const events=[];
  for(const row of rows){
    const item={row,xs:inputs(row),forecasts:{}};
    events.push({t:row.entryMs,close:0,item},{t:row.closeMs,close:1,item});
  }
  // On a timestamp tie ALL predictions precede ALL label updates.
  events.sort((a,b)=>a.t-b.t||a.close-b.close||a.item.row.id.localeCompare(b.item.row.id));
  for(const {item:{row,xs,forecasts},close} of events){
    for(const k of TARGETS){
      const h=heads[k];
      if(close){
        if(row[k]===1||row[k]===0)update(h,xs,row[k],forecasts[k]);
      }else if(warm(h)){
        forecasts[k]=[...h.weights.map((w,i)=>predict(w,xs[i])),baseline(h)];
      }
    }
  }
  const metrics=Object.fromEntries(TARGETS.map(k=>[k,report(heads[k])]));
  return {heads,metrics};
}
function explanation(w,x,role){
  let best=0,label='';
  for(let j=0;j<x.length;j++){
    const delta=w[j+1]*x[j], e=j-role.indices.length;
    if(Math.abs(delta)<=Math.abs(best)||e>=0&&e%2===1)continue;
    best=delta;
    label=e<0?dim[role.indices[j]]:labels[role.extra[e/2]];
  }
  return label?label+(best>0?' ↑':' ↓'):'';
}
function assess(model,row){
  const xs=inputs(row);
  return ROLES.map((role,i)=>{
    const estimates={};
    for(const k of TARGETS){
      const h=model?.heads[k];
      if(!h || model.metrics[k].agents[i].status!=='BETTER')continue;
      estimates[k]={p:fixed(predict(h.weights[i],xs[i])),factor:explanation(h.weights[i],xs[i],role)};
    }
    return {id:role.id,name:role.name,vote:'OBSERVE',mode:'SHADOW_ONLY',estimates};
  });
}
function createLearning(){
  let cache=null;
  function refresh(positions,now){
    // Separate from the v3 training cutover. Require original v1.4 receipts
    // and native entry vectors, including those already stored in the ledger.
    const rows=buildRows(positions,0,{agents:true,asOfMs:now-1});
    const key=JSON.stringify(rows);
    if(cache?.key===key)return cache.summary;
    const groups=new Map();
    for(const r of rows){
      const k=r.setup+'_'+r.tf;
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(r);
    }
    const models=new Map(), cohorts={};
    let last=0;
    for(const [key,batch] of groups){
      const model=fit(batch);
      models.set(key,model);
      const routes={};
      for(const r of batch){
        last=Math.max(last,r.closeMs);
        const k=['RECLAIM','DIRECT','BREAK_ONLY','UNCONFIRMED','WARMUP'].includes(r.context?.route)?r.context.route:'UNKNOWN';
        const bucket=routes[k]||={n:0,wins:0,net:0};
        bucket.n++;bucket.wins+=r.profit;bucket.net+=r.net;
      }
      const constant=dim.filter((_,j)=>batch.every(r=>r.vec16[j]===batch[0].vec16[j]));
      cohorts[key]={metrics:model.metrics,routes,constant};
    }
    const closed=Object.values(positions||{}).filter(p=>p?.source==='PAPER_CLOUD'&&p.status==='CLOSED').length;
    const summary={schema,closed,mode:'SHADOW_ONLY',samples:rows.length,lastCloseMs:last||null,
      roles:ROLES.map(({id,name})=>({id,name})),cohorts};
    cache={key,summary,models};
    return summary;
  }
  function observe(result,stream){
    const row=result.radarEntry, signal=result.signal;
    if(!row)return;
    const context=row.learningContext || observeDecision(result,stream);
    const feature=signal?.mlEntryV3;
    if(!feature || feature.asOfMs!==row.ts || feature.symbol!==row.symbol ||
        feature.tf!==row.tf || feature.setup!==row.strategyKey)return;
    feature.context=context;
    const model=cache?.summary.lastCloseMs<row.ts?cache.models.get(feature.setup+'_'+feature.tf):null;
    const agents=assess(model,feature);
    row.agents12=agents;
    signal.agents12=agents;
    feature.prediction={schema,asOfMs:row.ts,lastCloseMs:cache?.summary.lastCloseMs||null,
      samples:model?.heads.profit.n||0,byAgent:Object.fromEntries(agents.filter(a=>Object.keys(a.estimates).length)
        .map(a=>[a.id,a.estimates]))};
  }
  return {refresh,observe};
}
module.exports={createLearning,fit,assess,ROLES,TARGETS};

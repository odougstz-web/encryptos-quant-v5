(function(root){
  'use strict';
  const labels={profit:'Lucro líquido',liq1:'Chegou à Liq1',surf:'Tocou o alvo Surf'};
  const routes={DIRECT:'Rompimento direto',RECLAIM:'Varreu e retomou',BREAK_ONLY:'Rompimento · varredura pendente',
    UNCONFIRMED:'Sem saída confirmada',WARMUP:'Histórico insuficiente',UNKNOWN:'Sem contexto registrado'};
  const states={COLLECTING:'Coletando',BETTER:'Menor erro',REVIEW:'Em revisão'};
  const num=x=>Number.isFinite(x)?x.toLocaleString('pt-BR',{maximumFractionDigits:8}):'—';
  const loss=x=>Number.isFinite(x)?x.toFixed(4).replace('.',','):'—';
  const fresh=t=>Number.isSafeInteger(t)&&Date.now()>=t&&Date.now()-t<=120000;
  const current=radar=>fresh(radar?.ts)&&radar.agentLearning?.mode==='SHADOW_ONLY'&&
    radar.agentLearning.schema==='paper.agents.v1';
  const candidates=radar=>Array.isArray(radar?.scannedQueue)?radar.scannedQueue.filter(r=>
    fresh(r?.learningContext?.asOfMs)&&r.learningContext.symbol===r.symbol):[];
  function context(radar,symbol){
    if(!current(radar))return null;
    const c=candidates(radar).find(r=>r.symbol===symbol)?.learningContext;
    if(!c?.box)return null;
    const info=[routes[c.route],c.phase && 'Fase 5m '+c.phase,
      Number.isFinite(c.level) && 'Nível '+num(c.level),
      Number.isFinite(c.close) && 'Último fecho 1m '+num(c.close)];
    if(c.box.state==='WARMUP')return info.filter(Boolean).join(' · ') || null;
    const state={ABOVE:num(c.box.count)+(c.box.count===1?' fecho acima':' fechos acima'),TOUCHED:'Tocou o teto',
      RETURNED:'Voltou à caixa',NO_CROSS:'Sem cruzamento'}[c.box.state];
    const sweep=c.sweep;
    const detail={SWEPT:'Varreu',RECLAIMED:'Recuperou',RESUMED:'Retomou'}[sweep?.stage];
    return [...info,state,'piso '+num(c.box.floor),'teto '+num(c.box.ceiling),
      detail && (detail+' · fundo '+num(sweep.defended)+' · teto 15m '+num(sweep.hi)),
      sweep?.macroAccepted?'Acima do teto de 15m':''].filter(Boolean).join(' · ');
  }
  let radar=null, period='E3_5m', outcome='profit', symbol='';
  function draw(){
    const host=document.getElementById('eq-agent-content'), status=document.getElementById('eq-agent-status');
    if(!host||!status)return;
    if(!current(radar)){
      status.textContent=radar?'Sem leitura recente':'Aguardando Cloud';
      host.textContent='Aguardando o Radar Cloud com os 12 agentes. Estimativas antigas ficam ocultas.';
      return;
    }
    const report=radar.agentLearning;
    status.textContent=' · '+num(report.samples)+' de '+num(report.closed)+' fechamentos Cloud · observação';
    if(!document.getElementById('eq-agent-lab')?.open)return;
    host.replaceChildren();
    function add(parent,tag,text,style){
      const el=document.createElement(tag);
      if(text!=null)el.textContent=text;
      if(style)el.style.cssText=style;
      parent.appendChild(el);
      return el;
    }
    const bar=add(host,'div',null,'display:flex;gap:8px;flex-wrap:wrap;align-items:center');
    function select(title,options,value,change){
      const el=add(bar,'select',null,'background:#14191e;color:#e2e8f0;border:1px solid #38434e;border-radius:7px;padding:7px;max-width:100%');
      el.setAttribute('aria-label',title);
      for(const [k,v] of options)add(el,'option',v).value=k;
      el.value=value;
      el.onchange=()=>{change(el.value);draw();};
    }
    const rows=candidates(radar);
    const periods=Array.from(new Set(['E1_5m','E2_5m','E3_5m',...Object.keys(report.cohorts||{}),
      ...rows.map(x=>x.strategyKey+'_'+x.tf)])).filter(k=>/^E[123]_(1|5|15)m$/.test(k)).sort();
    select('Estratégia e período',periods.map(x=>[x,x.replace('_',' · ')]),period,x=>period=x);
    select('O que prever',Object.entries(labels),outcome,x=>outcome=x);
    const choices=rows.filter(x=>x.strategyKey+'_'+x.tf===period);
    const chosen=choices.find(x=>x.symbol===symbol)||choices[0];
    if(chosen){
      symbol=chosen.symbol;
      select('Ativo avaliado',choices.map(x=>[x.symbol,x.symbol]),symbol,x=>symbol=x);
      add(host,'p',context(radar,symbol)||'Aguardando velas fechadas de 1m e 5m.','color:#75dfdb;margin:10px 0');
    }else add(bar,'span','Sem ativo desse grupo no ciclo atual.');
    const group=report.cohorts?.[period], m=group?.metrics?.[outcome];
    if(!m?.n)add(host,'p','Sem exemplos válidos para este filtro. É preciso um fechamento Cloud com vetor e recibo da entrada.','color:#f1c97a;margin-top:8px');
    add(host,'p',[num(m?.n||0)+' exemplos',num(m?.yes||0)+' positivos',
      num(m?.tested||0)+' avaliados em sequência','Erro da frequência histórica '+loss(m?.base)].join('  ·  '),
      'margin:10px 0;font-variant-numeric:tabular-nums');
    if(group?.metrics?.profit?.n>=2 && group.constant?.length){
      add(host,'p','Vec16 sem variação neste grupo · '+group.constant.join(', '),'color:#f1c97a;margin:6px 0');
    }
    const wrap=add(host,'div',null,'overflow:auto');
    const table=add(wrap,'table',null,'min-width:560px;width:100%;font-size:12px;text-align:left;border-collapse:collapse');
    const tr=add(table,'tr');
    for(const v of ['Agente','Brier ↓','Avaliação','Estimativa','Maior contribuição'])add(tr,'th',v,'padding:6px;color:#94a3b8');
    for(const role of report.roles||[]){
      const metric=m?.agents?.find(a=>a.id===role.id);
      const estimate=metric?.status==='BETTER' && chosen?.agents12?.find(a=>a.id===role.id)?.estimates?.[outcome];
      const row=add(table,'tr',null,'border-top:1px solid #28323b');
      [role.id+' · '+role.name,loss(metric?.brier),states[metric?.status]||'Coletando',
        Number.isFinite(estimate?.p)?num(Math.round(estimate.p*100))+'%':'—',estimate?.factor||'—'].forEach((v,i)=>
          add(row,'td',v,'padding:6px;'+(i===2&&estimate?'color:#6ee7b7':'')));
    }
    for(const [k,r] of Object.entries(group?.routes||{})){
      add(host,'div',(routes[k]||'Outros')+' · '+num(r.wins)+' com lucro em '+num(r.n)+' · US$ '+num(Math.round(r.net*100)/100),
        'margin-top:6px;color:#bbcedd');
    }
    add(host,'p','Brier mede o erro da previsão. Menor é melhor. A estimativa aparece em sinais com Vec16 quando o agente supera a frequência histórica após pelo menos 30 testes e 5 exemplos de cada classe na janela recente. A seta indica a direção da contribuição. O resultado não muda ordens, stops ou ranking.',
      'margin:10px 0;color:#a4afbf');
  }
  root.EncryptosAgentLab={context,sync(data){radar=data;draw();}};
  if(typeof document!=='undefined'){
    const box=document.getElementById('eq-agent-lab');
    if(box){
      box.addEventListener('toggle',draw);
      setInterval(()=>{if(radar&&!current(radar)){draw();radar=null;}},5000);
    }
  }
})(typeof globalThis==='undefined'?window:globalThis);
